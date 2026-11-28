// STOK SERVİSİ (Modül 03) — stokla ilgili tüm veritabanı işlemleri burada.
// API rotaları sadece girdiyi doğrular, yetkiyi kontrol eder ve bu
// fonksiyonları çağırır; iş kuralları tek bir yerde kalır.
import "server-only";
import Decimal from "decimal.js";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { Prisma, StockMovementType, type Product } from "@/generated/prisma/client";
import { toBaseUnit } from "@/server/calc/unit-convert";
import {
  assertSufficientStock,
  balanceKey,
  computeBalances,
  isBelowCritical,
} from "@/server/calc/stock-balance";

type Tx = Prisma.TransactionClient;

// Stok çıkışı/transferi içeren işlemler SERIALIZABLE yalıtım seviyesinde
// çalışır. Sebep: iki depocu aynı anda aynı malı çıkarmaya çalışırsa, ikisi
// de "depoda 60 var" görüp ikisi de 60 çıkarabilirdi (negatif stok).
// Serializable seviyede veritabanı bu çakışmayı fark edip işlemlerden birini
// geri alır; API katmanı bunu "tekrar deneyin" (409) olarak döner.
const SERIALIZABLE = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
};

// Kullanıcı miktarı hangi birimle girdi: temel birim (kg), satış birimi
// (torba) veya alış birimi (ton). Stok her zaman temel birimle yazılır.
export type QuantityUnit = "BASE" | "SALES" | "PURCHASE";

export function quantityToBase(
  product: Pick<Product, "unitsPerSalesUnit" | "unitsPerPurchaseUnit" | "purchaseUnit">,
  quantity: Decimal,
  unit: QuantityUnit,
): Decimal {
  if (unit === "BASE") return quantity;
  if (unit === "SALES") return toBaseUnit(quantity, product.unitsPerSalesUnit.toString());
  if (!product.purchaseUnit || !product.unitsPerPurchaseUnit) {
    throw new BusinessRuleError("Bu ürün için alış birimi tanımlı değil.", 400);
  }
  return toBaseUnit(quantity, product.unitsPerPurchaseUnit.toString());
}

export async function getProductOrThrow(productId: string): Promise<Product> {
  const product = await db.product.findUnique({ where: { id: productId } });
  if (!product || !product.isActive) {
    throw new BusinessRuleError("Ürün bulunamadı.", 404);
  }
  return product;
}

// Tek bir ürünün tek bir depodaki güncel bakiyesi (temel birim cinsinden).
export async function getBalance(
  tx: Tx,
  productId: string,
  warehouseId: string,
): Promise<Decimal> {
  const [inbound, outbound] = await Promise.all([
    tx.stockMovement.aggregate({
      where: { productId, targetWarehouseId: warehouseId },
      _sum: { quantity: true },
    }),
    tx.stockMovement.aggregate({
      where: { productId, sourceWarehouseId: warehouseId },
      _sum: { quantity: true },
    }),
  ]);
  const inQty = new Decimal(inbound._sum.quantity?.toString() ?? 0);
  const outQty = new Decimal(outbound._sum.quantity?.toString() ?? 0);
  return inQty.minus(outQty);
}

export type StockOverviewRow = {
  productId: string;
  code: string;
  name: string;
  baseUnit: string;
  salesUnit: string;
  unitsPerSalesUnit: string;
  byWarehouse: Record<string, string>; // warehouseId -> miktar (temel birim)
  total: string;
  isCritical: boolean;
};

/**
 * Tüm ürünlerin depo bazında bakiyesi. `asOf` verilirse o anki DEĞİL, o
 * tarihin sonundaki durumu gösterir (o tarihten sonraki hareketler hariç
 * tutulur) — brifteki "hangi gün hangi depoda kaç adet vardı" ihtiyacı.
 */
export async function getStockOverview(asOf?: Date): Promise<StockOverviewRow[]> {
  const dateFilter = asOf ? { createdAt: { lte: asOf } } : {};

  // SUM işlemini veritabanına yaptırıyoruz (GROUP BY); hareket sayısı
  // yıllar içinde büyüse de uygulamaya taşınan veri ürün×depo sayısı kadar kalır.
  const [products, inboundGroups, outboundGroups] = await Promise.all([
    db.product.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }),
    db.stockMovement.groupBy({
      by: ["productId", "targetWarehouseId"],
      where: { targetWarehouseId: { not: null }, ...dateFilter },
      _sum: { quantity: true },
    }),
    db.stockMovement.groupBy({
      by: ["productId", "sourceWarehouseId"],
      where: { sourceWarehouseId: { not: null }, ...dateFilter },
      _sum: { quantity: true },
    }),
  ]);

  const balances = computeBalances(
    inboundGroups.map((g) => ({
      productId: g.productId,
      warehouseId: g.targetWarehouseId!,
      quantity: g._sum.quantity?.toString() ?? 0,
    })),
    outboundGroups.map((g) => ({
      productId: g.productId,
      warehouseId: g.sourceWarehouseId!,
      quantity: g._sum.quantity?.toString() ?? 0,
    })),
  );

  const warehouses = await db.warehouse.findMany({ where: { isActive: true } });

  return products.map((product) => {
    const byWarehouse: Record<string, string> = {};
    let total = new Decimal(0);
    for (const warehouse of warehouses) {
      const qty = balances.get(balanceKey(product.id, warehouse.id)) ?? new Decimal(0);
      byWarehouse[warehouse.id] = qty.toString();
      total = total.plus(qty);
    }
    return {
      productId: product.id,
      code: product.code,
      name: product.name,
      baseUnit: product.baseUnit,
      salesUnit: product.salesUnit,
      unitsPerSalesUnit: product.unitsPerSalesUnit.toString(),
      byWarehouse,
      total: total.toString(),
      isCritical: isBelowCritical(total, product.criticalStockLevel.toString()),
    };
  });
}

/** Mal girişi (tedarikçiden alım). Miktar temel birime çevrilmiş olarak gelir. */
export async function recordStockIn(input: {
  productId: string;
  warehouseId: string;
  quantityBase: Decimal;
  userId: string;
}) {
  return db.stockMovement.create({
    data: {
      productId: input.productId,
      type: StockMovementType.PURCHASE_IN,
      quantity: input.quantityBase.toString(),
      targetWarehouseId: input.warehouseId,
      createdById: input.userId,
    },
  });
}

/**
 * Sayım düzeltmesi: kullanıcı depoda SAYDIĞI miktarı girer, sistem farkı
 * hesaplayıp fazla ise giriş, eksik ise çıkış hareketi yazar. Fark yoksa
 * hareket yazılmaz. Böylece "sayım sistemle tutsun" hedefine ulaşmak için
 * kimsenin elle fark hesaplaması gerekmez.
 */
export async function recordStockCount(input: {
  productId: string;
  warehouseId: string;
  countedQuantityBase: Decimal;
  userId: string;
}) {
  return db.$transaction(async (tx) => {
    const current = await getBalance(tx, input.productId, input.warehouseId);
    const difference = input.countedQuantityBase.minus(current);

    if (difference.isZero()) {
      return { movement: null, previous: current, difference };
    }

    const movement = await tx.stockMovement.create({
      data: {
        productId: input.productId,
        type: StockMovementType.ADJUSTMENT,
        quantity: difference.abs().toString(),
        // Fark pozitifse depoya giriş, negatifse depodan çıkış.
        targetWarehouseId: difference.isPositive() ? input.warehouseId : null,
        sourceWarehouseId: difference.isNegative() ? input.warehouseId : null,
        referenceType: "STOCK_COUNT",
        createdById: input.userId,
      },
    });
    return { movement, previous: current, difference };
  }, SERIALIZABLE);
}

/**
 * Depolar arası transfer: tek işlem (transaction) içinde kaynaktan çıkış +
 * hedefe giriş. İkisi birlikte ya yazılır ya hiç yazılmaz; yarım kalmış bir
 * transfer (mal bir depodan çıkmış ama diğerine girmemiş) oluşamaz.
 */
export async function recordTransfer(input: {
  productId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantityBase: Decimal;
  userId: string;
}) {
  if (input.fromWarehouseId === input.toWarehouseId) {
    throw new BusinessRuleError("Kaynak ve hedef depo aynı olamaz.", 400);
  }

  return db.$transaction(async (tx) => {
    const available = await getBalance(tx, input.productId, input.fromWarehouseId);
    assertSufficientStock(available, input.quantityBase);

    // İki hareketi aynı referansla bağlıyoruz ki raporda "bu giriş, şu
    // çıkışın karşılığıdır" diye eşleştirilebilsin.
    const transferRef = crypto.randomUUID();
    const common = {
      productId: input.productId,
      quantity: input.quantityBase.toString(),
      referenceType: "TRANSFER",
      referenceId: transferRef,
      createdById: input.userId,
    };

    const out = await tx.stockMovement.create({
      data: { ...common, type: StockMovementType.TRANSFER_OUT, sourceWarehouseId: input.fromWarehouseId },
    });
    const into = await tx.stockMovement.create({
      data: { ...common, type: StockMovementType.TRANSFER_IN, targetWarehouseId: input.toWarehouseId },
    });
    return { transferRef, out, into };
  }, SERIALIZABLE);
}

export async function getRecentMovements(limit = 25) {
  return db.stockMovement.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      product: { select: { code: true, name: true, baseUnit: true } },
      sourceWarehouse: { select: { name: true } },
      targetWarehouse: { select: { name: true } },
      createdBy: { select: { fullName: true } },
    },
  });
}
