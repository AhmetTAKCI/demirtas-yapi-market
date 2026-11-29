import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftInvoice } from "../calc/order-calc";
import { buildInvoiceXml, xml, type UblInvoice } from "./ubl-tr";

// Uçtan uca senaryodaki fatura: çimento (%10 satır isk.), demir, %1 KDV'li hurda, %5 genel iskonto.
const raw = [
  { code: "CMN-0001", name: 'Çimento 50 kg & "özel" <A>', unit: "TORBA", quantity: 60, unitPrice: "310.03", lineDiscountPercent: 10, vatRate: 20 },
  { code: "DMR-0001", name: "İnşaat Demiri Ø8", unit: "KG", quantity: 2500, unitPrice: "31.79", lineDiscountPercent: 0, vatRate: 20 },
  { code: "KRS-0003", name: "Hurda", unit: "KG", quantity: 300, unitPrice: "12.74", lineDiscountPercent: 0, vatRate: 1 },
];
const draft = draftInvoice(raw.map((l) => ({ ...l, orderItemId: l.code, productId: l.code })), 5);
const base: UblInvoice = {
  number: "DYM2026000000001",
  ettn: "3f2b6c1e-8f0a-4c53-9a51-0f6d3c9b7a10",
  issueDate: new Date("2026-11-28T00:00:00Z"),
  issuedAt: new Date("2026-11-28T11:05:09Z"),
  dueDate: new Date("2026-12-28T00:00:00Z"),
  generalDiscountPercent: 5,
  order: { number: "SP2026-000001", date: new Date("2026-11-28T00:00:00Z") },
  despatch: { number: "DYI2026000000001", date: new Date("2026-11-28T00:00:00Z") },
  supplier: { taxId: "1288331521", name: "Demirtaş Yapı Market", taxOffice: "Sivas", street: null, district: "Merkez", city: "Sivas", phone: null, email: null },
  customer: { taxId: "7279206511", name: "Tekin Boya Ltd. Şti.", taxOffice: "Erzincan", street: null, district: "Merkez", city: "Sivas", phone: "0543 078 73 41", email: "muhasebe@tekinyapi.com" },
  lines: raw.map((l, i) => ({ ...l, netAmount: draft.lines[i].result.netAmount, vatAmount: draft.lines[i].result.vatAmount })),
  grandTotal: draft.totals.grandTotal,
};

describe("buildInvoiceXml (UBL-TR 1.2)", () => {
  const out = buildInvoiceXml(base);
  // Resmi GİB şemasıyla (XSD + schematron) elle doğrulama için örnek dosya yazdırma.
  if (process.env.UBL_SAMPLE_OUT) {
    writeFileSync(`${process.env.UBL_SAMPLE_OUT}/vkn.xml`, out);
    writeFileSync(`${process.env.UBL_SAMPLE_OUT}/tckn.xml`, buildInvoiceXml({ ...base, customer: { ...base.customer, taxId: "33917170214", name: "Hasan Doğan - Doğan Nalbur" } }));
  }

  it("toplamlar ekrandaki faturayla aynı", () => {
    expect(out).toContain('<cbc:PayableAmount currencyID="TRY">113354.16</cbc:PayableAmount>');
    expect(out).toContain('<cac:TaxTotal><cbc:TaxAmount currencyID="TRY">18317.47</cbc:TaxAmount>');
  });

  it("farklı KDV oranlarını ayrı TaxSubtotal olarak yazar", () => {
    expect(out).toContain('<cbc:TaxableAmount currencyID="TRY">91405.79</cbc:TaxableAmount><cbc:TaxAmount currencyID="TRY">18281.16</cbc:TaxAmount><cbc:Percent>20</cbc:Percent>');
    expect(out).toContain('<cbc:TaxableAmount currencyID="TRY">3630.90</cbc:TaxableAmount><cbc:TaxAmount currencyID="TRY">36.31</cbc:TaxAmount><cbc:Percent>1</cbc:Percent>');
  });

  it("satır ve genel iskontoyu ayrı yazar", () => {
    expect(out).toContain("Satır iskontosu</cbc:AllowanceChargeReason><cbc:MultiplierFactorNumeric>0.1</cbc:MultiplierFactorNumeric><cbc:Amount currencyID=\"TRY\">1860.18");
    expect(out).toContain("Genel iskonto</cbc:AllowanceChargeReason><cbc:MultiplierFactorNumeric>0.05</cbc:MultiplierFactorNumeric><cbc:Amount currencyID=\"TRY\">837.08");
  });

  it("torba BG, kg KGM birim koduyla; saat İstanbul'a göre", () => {
    expect(out).toContain('unitCode="BG">60<');
    expect(out).toContain("<cbc:IssueTime>14:05:09</cbc:IssueTime>");
  });

  it("özel karakterleri kaçırır (XML enjeksiyonu olmaz)", () => {
    expect(out).toContain("Çimento 50 kg &amp; &quot;özel&quot; &lt;A&gt;");
    expect(xml("a\u0000b\u001f")).toBe("ab");
  });

  it("TCKN'li müşteride ad ve soyadı ayırır", () => {
    const o = buildInvoiceXml({ ...base, customer: { ...base.customer, taxId: "33917170214", name: "Hasan Doğan - Doğan Nalbur" } });
    expect(o).toContain("<cbc:FirstName>Hasan</cbc:FirstName><cbc:FamilyName>Doğan</cbc:FamilyName>");
  });

  it("geçersiz VKN'de ve saklı tutarla uyuşmayan satırda XML üretmez", () => {
    expect(() => buildInvoiceXml({ ...base, customer: { ...base.customer, taxId: "7279206512" } })).toThrow(/geçerli VKN/);
    expect(() => buildInvoiceXml({ ...base, lines: [{ ...base.lines[0], netAmount: "1" }, ...base.lines.slice(1)] })).toThrow(/uyuşmuyor/);
  });
});
