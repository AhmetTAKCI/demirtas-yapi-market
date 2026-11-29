// Faturayı veritabanından okuyup UBL-TR girdisine çevirir.
import "server-only";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { buildInvoiceXml, type UblParty } from "./ubl-tr";

// Satıcı (Demirtaş) bilgileri. Firma hayali olduğu için varsayılan VKN, GİB'in
// UBL-TR örnek faturasındaki numaradır; gerçek kurulumda .env'den verilir.
function supplier(): UblParty {
  return {
    taxId: process.env.COMPANY_TAX_ID || "1288331521",
    name: process.env.COMPANY_NAME || "Demirtaş Yapı Market",
    taxOffice: process.env.COMPANY_TAX_OFFICE || "Sivas",
    street: process.env.COMPANY_STREET || null,
    district: process.env.COMPANY_DISTRICT || "Merkez",
    city: process.env.COMPANY_CITY || "Sivas",
    phone: null,
    email: null,
  };
}

export async function getInvoiceXml(id: string): Promise<{ number: string; xml: string }> {
  const inv = await db.invoice.findUnique({
    where: { id },
    include: {
      party: true,
      lines: { include: { product: true }, orderBy: { id: "asc" } },
      dispatchNote: { include: { order: true } },
    },
  });
  if (!inv) throw new BusinessRuleError("Fatura bulunamadı.", 404);

  const xml = buildInvoiceXml({
    number: inv.number,
    ettn: inv.ettn,
    issueDate: inv.invoiceDate,
    issuedAt: inv.createdAt,
    dueDate: inv.dueDate,
    generalDiscountPercent: inv.generalDiscountPercent.toString(),
    order: inv.dispatchNote
      ? { number: inv.dispatchNote.order.number, date: new Date(inv.dispatchNote.order.createdAt.getTime() + 3 * 3_600_000) }
      : undefined,
    despatch: inv.dispatchNote ? { number: inv.dispatchNote.number, date: inv.dispatchNote.dispatchDate } : undefined,
    supplier: supplier(),
    customer: {
      taxId: inv.party.taxId,
      name: inv.party.name,
      taxOffice: inv.party.taxOffice,
      street: inv.party.address,
      district: inv.party.district,
      city: inv.party.city,
      phone: inv.party.phone,
      email: inv.party.email,
    },
    lines: inv.lines.map((l) => ({
      code: l.product.code,
      name: l.product.name,
      unit: l.product.salesUnit,
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      lineDiscountPercent: l.lineDiscountPercent.toString(),
      vatRate: l.vatRate,
      netAmount: l.lineNetAmount.toString(),
      vatAmount: l.lineVatAmount.toString(),
    })),
    grandTotal: inv.grandTotal.toString(),
  });
  return { number: inv.number, xml };
}
