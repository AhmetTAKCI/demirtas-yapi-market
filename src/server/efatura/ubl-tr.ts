// e-FATURA: UBL-TR 1.2 XML üretimi (Modül 05). Saf fonksiyon, ubl-tr.test.ts ile test edilir.
//
// Tutarlar yeniden YORUMLANMAZ: faturada saklı satır tutarlarıyla aynı hesap
// motorundan gelir ve eşleşmezse XML üretilmez (faturada başka, XML'de başka
// tutar olamaz).
//
// İskonto: satır ve genel iskonto, her satırda iki ayrı AllowanceCharge olarak
// yazılır. Genel iskonto belge düzeyinde yazılsaydı karışık KDV'li faturada
// hangi oranın matrahından düşüldüğü belirsiz kalırdı.
//
// İmza: mali mühür/e-imza entegratörde atılır. Buradaki UBLExtensions ve
// cac:Signature, şemanın zorunlu kıldığı yer tutuculardır.
import Decimal from "decimal.js";
import { BusinessRuleError } from "../../lib/errors";
import { calculateInvoiceLine } from "../calc/invoice-calc";
import { isValidTckn, isValidVkn } from "../import/parsers";

// UN/ECE Rec 20/21 birim kodları (GİB UBL-TR_Codelist içindekiler).
const UNIT_CODES: Record<string, string> = {
  KG: "KGM", TORBA: "BG", TON: "TNE", ADET: "C62", METRE: "MTR", M2: "MTK",
  KOVA: "BJ", KUTU: "BX", PAKET: "PA", RULO: "RO", BOY: "C62", MAKARA: "SO",
};

export type UblParty = {
  taxId: string | null;
  name: string;
  taxOffice: string | null;
  street: string | null;
  district: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
};

export type UblInvoice = {
  number: string;
  ettn: string;
  issueDate: Date; // takvim günü (UTC gece yarısı)
  issuedAt: Date; // kesildiği an
  dueDate: Date;
  generalDiscountPercent: Decimal.Value;
  order?: { number: string; date: Date };
  despatch?: { number: string; date: Date };
  supplier: UblParty;
  customer: UblParty;
  lines: Array<{
    code: string;
    name: string;
    unit: string;
    quantity: Decimal.Value;
    unitPrice: Decimal.Value;
    lineDiscountPercent: Decimal.Value;
    vatRate: number;
    netAmount: Decimal.Value; // faturada saklı matrah
    vatAmount: Decimal.Value;
  }>;
  grandTotal: Decimal.Value;
};

// XML 1.0'da yasak denetim karakterleri atılır, özel karakterler kaçırılır.
export function xml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const el = (tag: string, value: string | null | undefined, attrs = "") => (value ? `<${tag}${attrs}>${xml(value)}</${tag}>` : "");
const money = (tag: string, value: Decimal.Value) => `<${tag} currencyID="TRY">${new Decimal(value).toFixed(2)}</${tag}>`;
const day = (d: Date) => d.toISOString().slice(0, 10);

function scheme(party: UblParty, who: string): "VKN" | "TCKN" {
  const id = party.taxId ?? "";
  // Satıcı numarası yapılandırmadan gelir (hayali firma, GİB örnek numarası):
  // yalnız hane sayısına bakılır. Müşteride kontrol hanesi zorunludur.
  if (who === "Satıcı" && /^\d{10,11}$/.test(id)) return id.length === 10 ? "VKN" : "TCKN";
  if (isValidVkn(id)) return "VKN";
  if (isValidTckn(id)) return "TCKN";
  throw new BusinessRuleError(`${who} için geçerli VKN/TCKN yok (${id || "boş"}); e-Fatura üretilemez. Cari kartını düzeltin.`);
}

function address(p: UblParty, who: string): string {
  if (!p.city) throw new BusinessRuleError(`${who} için il bilgisi yok; e-Fatura üretilemez.`);
  return `<cac:PostalAddress>${el("cbc:StreetName", p.street)}<cbc:CitySubdivisionName>${xml(p.district ?? "Merkez")}</cbc:CitySubdivisionName><cbc:CityName>${xml(p.city)}</cbc:CityName><cac:Country><cbc:IdentificationCode>TR</cbc:IdentificationCode><cbc:Name>Türkiye</cbc:Name></cac:Country></cac:PostalAddress>`;
}

function party(p: UblParty, who: string): string {
  const s = scheme(p, who);
  // Gerçek kişi (TCKN): ad ve soyad zorunlu. "Hasan Doğan - Doğan Nalbur" → Hasan / Doğan.
  let person = "";
  if (s === "TCKN") {
    const words = p.name.split(" - ")[0].trim().split(/\s+/);
    const family = words.length > 1 ? words.pop()! : words[0];
    person = `<cac:Person>${el("cbc:FirstName", words.join(" "))}${el("cbc:FamilyName", family)}</cac:Person>`;
  }
  const contact = p.phone || p.email
    ? `<cac:Contact>${el("cbc:Telephone", p.phone)}${el("cbc:ElectronicMail", p.email)}</cac:Contact>`
    : "";
  const taxScheme = p.taxOffice ? `<cac:PartyTaxScheme><cac:TaxScheme>${el("cbc:Name", p.taxOffice)}</cac:TaxScheme></cac:PartyTaxScheme>` : "";
  return `<cac:Party><cac:PartyIdentification>${el("cbc:ID", p.taxId, ` schemeID="${s}"`)}</cac:PartyIdentification><cac:PartyName>${el("cbc:Name", p.name)}</cac:PartyName>${address(p, who)}${taxScheme}${contact}${person}</cac:Party>`;
}

function taxSubtotal(base: Decimal, vat: Decimal, rate: number): string {
  return `<cac:TaxSubtotal>${money("cbc:TaxableAmount", base)}${money("cbc:TaxAmount", vat)}<cbc:Percent>${rate}</cbc:Percent><cac:TaxCategory><cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`;
}

function allowance(reason: string, percent: Decimal, amount: Decimal, base: Decimal): string {
  if (amount.isZero()) return "";
  return `<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator>${el("cbc:AllowanceChargeReason", reason)}<cbc:MultiplierFactorNumeric>${percent.div(100).toString()}</cbc:MultiplierFactorNumeric>${money("cbc:Amount", amount)}${money("cbc:BaseAmount", base)}</cac:AllowanceCharge>`;
}

export function buildInvoiceXml(inv: UblInvoice): string {
  const zero = new Decimal(0);
  let gross = zero, discount = zero, net = zero, vat = zero;
  const byRate = new Map<number, { base: Decimal; vat: Decimal }>();

  const lines = inv.lines.map((l, i) => {
    const r = calculateInvoiceLine(l, inv.generalDiscountPercent);
    if (!r.netAmount.eq(l.netAmount) || !r.vatAmount.eq(l.vatAmount)) {
      throw new BusinessRuleError(`Fatura satırı ${i + 1} saklı tutarla uyuşmuyor; XML üretilmedi.`);
    }
    const unitCode = UNIT_CODES[l.unit];
    if (!unitCode) throw new BusinessRuleError(`Birim kodu tanımsız: ${l.unit}`);
    gross = gross.plus(r.grossAmount);
    discount = discount.plus(r.lineDiscountAmount).plus(r.generalDiscountAmount);
    net = net.plus(r.netAmount);
    vat = vat.plus(r.vatAmount);
    const group = byRate.get(l.vatRate) ?? { base: zero, vat: zero };
    byRate.set(l.vatRate, { base: group.base.plus(r.netAmount), vat: group.vat.plus(r.vatAmount) });

    return `<cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="${unitCode}">${new Decimal(l.quantity).toString()}</cbc:InvoicedQuantity>${money("cbc:LineExtensionAmount", r.netAmount)}`
      + allowance("Satır iskontosu", new Decimal(l.lineDiscountPercent), r.lineDiscountAmount, r.grossAmount)
      + allowance("Genel iskonto", new Decimal(inv.generalDiscountPercent), r.generalDiscountAmount, r.grossAmount.minus(r.lineDiscountAmount))
      + `<cac:TaxTotal>${money("cbc:TaxAmount", r.vatAmount)}${taxSubtotal(r.netAmount, r.vatAmount, l.vatRate)}</cac:TaxTotal>`
      + `<cac:Item>${el("cbc:Name", l.name)}<cac:SellersItemIdentification>${el("cbc:ID", l.code)}</cac:SellersItemIdentification></cac:Item>`
      + `<cac:Price><cbc:PriceAmount currencyID="TRY">${new Decimal(l.unitPrice).toString()}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`;
  });

  const total = net.plus(vat);
  if (!total.eq(inv.grandTotal)) throw new BusinessRuleError("Fatura toplamı saklı tutarla uyuşmuyor; XML üretilmedi.");

  const supplierScheme = scheme(inv.supplier, "Satıcı");
  const time = inv.issuedAt.toLocaleTimeString("en-GB", { timeZone: "Europe/Istanbul", hour12: false });
  const taxTotals = [...byRate.entries()].sort((a, b) => b[0] - a[0]).map(([rate, g]) => taxSubtotal(g.base, g.vat, rate)).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2" xmlns:n4="http://www.altova.com/samplexml/other-namespace">
<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><n4:auto-generated_for_wildcard/></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>
<cbc:UBLVersionID>2.1</cbc:UBLVersionID>
<cbc:CustomizationID>TR1.2</cbc:CustomizationID>
<cbc:ProfileID>TEMELFATURA</cbc:ProfileID>
<cbc:ID>${xml(inv.number)}</cbc:ID>
<cbc:CopyIndicator>false</cbc:CopyIndicator>
<cbc:UUID>${xml(inv.ettn)}</cbc:UUID>
<cbc:IssueDate>${day(inv.issueDate)}</cbc:IssueDate>
<cbc:IssueTime>${time}</cbc:IssueTime>
<cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode>
<cbc:DocumentCurrencyCode>TRY</cbc:DocumentCurrencyCode>
<cbc:LineCountNumeric>${inv.lines.length}</cbc:LineCountNumeric>
${inv.order ? `<cac:OrderReference><cbc:ID>${xml(inv.order.number)}</cbc:ID><cbc:IssueDate>${day(inv.order.date)}</cbc:IssueDate></cac:OrderReference>` : ""}
${inv.despatch ? `<cac:DespatchDocumentReference><cbc:ID>${xml(inv.despatch.number)}</cbc:ID><cbc:IssueDate>${day(inv.despatch.date)}</cbc:IssueDate></cac:DespatchDocumentReference>` : ""}
<cac:Signature><cbc:ID schemeID="VKN_TCKN">${xml(inv.supplier.taxId!)}</cbc:ID><cac:SignatoryParty><cac:PartyIdentification><cbc:ID schemeID="${supplierScheme}">${xml(inv.supplier.taxId!)}</cbc:ID></cac:PartyIdentification>${address(inv.supplier, "Satıcı")}</cac:SignatoryParty><cac:DigitalSignatureAttachment><cac:ExternalReference><cbc:URI>#Signature_${xml(inv.number)}</cbc:URI></cac:ExternalReference></cac:DigitalSignatureAttachment></cac:Signature>
<cac:AccountingSupplierParty>${party(inv.supplier, "Satıcı")}</cac:AccountingSupplierParty>
<cac:AccountingCustomerParty>${party(inv.customer, "Müşteri")}</cac:AccountingCustomerParty>
<cac:PaymentTerms><cbc:PaymentDueDate>${day(inv.dueDate)}</cbc:PaymentDueDate></cac:PaymentTerms>
<cac:TaxTotal>${money("cbc:TaxAmount", vat)}${taxTotals}</cac:TaxTotal>
<cac:LegalMonetaryTotal>${money("cbc:LineExtensionAmount", gross)}${money("cbc:TaxExclusiveAmount", net)}${money("cbc:TaxInclusiveAmount", total)}${money("cbc:AllowanceTotalAmount", discount)}${money("cbc:PayableAmount", total)}</cac:LegalMonetaryTotal>
${lines.join("\n")}
</Invoice>
`;
}
