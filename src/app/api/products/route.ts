// Yeni ürün kartı. Fiyat ve KDV bilgisi içerdiği için yetki: patron ve muhasebe.
// (Toplu ürün girişi Modül 06'daki Excel aktarımıyla yapılır; bu uç nokta
// aktarımdan sonra eklenen yeni ürünler içindir.)
import { z } from "zod";
import { Role, Unit } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { writeAuditLog } from "@/lib/audit";
import { db } from "@/lib/db";
import { nonNegativeDecimal, positiveDecimal } from "@/lib/validation";

const unitEnum = z.enum(Object.values(Unit) as [Unit, ...Unit[]]);

const schema = z
  .object({
    code: z.string().trim().min(1, "Ürün kodu boş olamaz.").max(50),
    name: z.string().trim().min(1, "Ürün adı boş olamaz.").max(200),
    // Brif: ürünler %20, %10 veya %1 KDV'li. Başka oran kabul etmiyoruz.
    vatRate: z.union([z.literal(1), z.literal(10), z.literal(20)]),
    baseUnit: unitEnum,
    salesUnit: unitEnum,
    unitsPerSalesUnit: positiveDecimal,
    purchaseUnit: unitEnum.nullable(),
    unitsPerPurchaseUnit: positiveDecimal.nullable(),
    criticalStockLevel: nonNegativeDecimal,
    listPrice: nonNegativeDecimal,
    costPrice: nonNegativeDecimal,
  })
  // Alış birimi seçildiyse çevrim katsayısı da zorunlu (ton seçip 1000 yazmamak gibi).
  .refine((v) => (v.purchaseUnit === null) === (v.unitsPerPurchaseUnit === null), {
    message: "Alış birimi ve çevrim katsayısı birlikte girilmeli.",
    path: ["unitsPerPurchaseUnit"],
  })
  // Satış birimi stok birimiyle aynıysa (kg satılan kg stoklu ürün) katsayı 1
  // olmak zorunda; aksi halde "1 kg = 50 kg" gibi tutarsız bir kart oluşur.
  .refine((v) => v.salesUnit !== v.baseUnit || v.unitsPerSalesUnit.eq(1), {
    message: "Satış birimi stok birimiyle aynıysa çevrim katsayısı 1 olmalı.",
    path: ["unitsPerSalesUnit"],
  });

export const POST = withApi([Role.PATRON, Role.MUHASEBE], async (request, { session }) => {
  const input = schema.parse(await request.json());

  const product = await db.product.create({
    data: {
      code: input.code,
      name: input.name,
      vatRate: input.vatRate,
      baseUnit: input.baseUnit,
      salesUnit: input.salesUnit,
      unitsPerSalesUnit: input.unitsPerSalesUnit.toString(),
      purchaseUnit: input.purchaseUnit,
      unitsPerPurchaseUnit: input.unitsPerPurchaseUnit?.toString() ?? null,
      criticalStockLevel: input.criticalStockLevel.toString(),
      listPrice: input.listPrice.toString(),
      costPrice: input.costPrice.toString(),
    },
  });

  await writeAuditLog({
    userId: session.userId,
    action: "PRODUCT_CREATE",
    entityType: "Product",
    entityId: product.id,
    after: product,
  });

  return Response.json({ productId: product.id }, { status: 201 });
});
