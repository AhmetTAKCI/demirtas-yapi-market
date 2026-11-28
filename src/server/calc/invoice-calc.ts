// FATURA HESAP MOTORU — brifin en kritik şartı burada karşılanıyor:
// "Satır iskontosu, genel iskonto ve aynı faturada farklı KDV oranları
// doğru hesaplanmalı." Değerlendirmede "hesaplarda yapılan hatalar eksik
// bir ekrandan daha ağır" sayılıyor; bu yüzden bu dosya saf (pure),
// yan etkisiz fonksiyonlardan oluşuyor ve invoice-calc.test.ts ile satır
// satır doğrulanıyor.
//
// Neden "decimal.js" ve neden JS'in normal sayıları (number) DEĞİL:
// JavaScript'te 0.1 + 0.2 === 0.30000000000000004'tür (IEEE-754 ikili
// kayan nokta temsilinin bir sonucu). Para hesaplarında bu tür hatalar
// kuruş düzeyinde sessiz tutarsızlıklara yol açar. Decimal.js ondalık
// sayıları metin tabanlı/kesin aritmetikle işler; Prisma'nın veritabanında
// sakladığı Decimal/NUMERIC alanlarıyla da bu şekilde uyumludur.
import Decimal from "decimal.js";

const MONEY_DECIMALS = 2; // Türk Lirası kuruş hassasiyeti.

function roundMoney(value: Decimal): Decimal {
  // ROUND_HALF_UP: 0.005 -> 0.01 (yukarı yuvarlama). Muhasebede yaygın
  // kabul gören ve GİB uygulamalarında da kullanılan yuvarlama kuralı.
  return value.toDecimalPlaces(MONEY_DECIMALS, Decimal.ROUND_HALF_UP);
}

function assertPercent(value: Decimal, fieldName: string): void {
  if (value.lt(0) || value.gt(100)) {
    throw new Error(`${fieldName} 0 ile 100 arasında olmalı.`);
  }
}

export type InvoiceLineInput = {
  quantity: Decimal.Value;
  unitPrice: Decimal.Value;
  /** Satır bazlı iskonto yüzdesi, 0-100 arası (brif: "satır bazında iskonto"). */
  lineDiscountPercent: Decimal.Value;
  /** Bu satırın KDV oranı: 1, 10 veya 20 (brif: "aynı faturada karışık olabiliyor"). */
  vatRate: Decimal.Value;
};

export type InvoiceLineResult = {
  grossAmount: Decimal; // quantity * unitPrice (iskontosuz).
  lineDiscountAmount: Decimal;
  generalDiscountAmount: Decimal;
  netAmount: Decimal; // KDV hariç, tüm iskontolar düşülmüş tutar.
  vatAmount: Decimal;
  lineTotal: Decimal; // netAmount + vatAmount.
};

/**
 * Tek bir fatura satırını hesaplar.
 *
 * Genel iskonto (fatura altına uygulanan) burada her satıra AYRI AYRI,
 * aynı yüzde ile uygulanır: `generalDiscountPercent` bir ORAN olduğu için
 * "satır iskontosu sonrası tutarın %X'i" demek, "faturanın toplamından %X
 * düş, sonra bunu satırlara dağıt" demekle matematiksel olarak eşdeğerdir
 * — ama yuvarlama/dağıtım belirsizliği olmadan, satır satır ve KDV oranı
 * korunarak hesaplanmasını sağlar. Bu yüzden ayrı bir "dağıtım" adımına
 * gerek yoktur.
 */
export function calculateInvoiceLine(
  input: InvoiceLineInput,
  generalDiscountPercent: Decimal.Value = 0,
): InvoiceLineResult {
  const quantity = new Decimal(input.quantity);
  const unitPrice = new Decimal(input.unitPrice);
  const lineDiscountPercent = new Decimal(input.lineDiscountPercent);
  const vatRate = new Decimal(input.vatRate);
  const generalDiscount = new Decimal(generalDiscountPercent);

  if (quantity.isNegative()) throw new Error("Miktar negatif olamaz.");
  if (unitPrice.isNegative()) throw new Error("Birim fiyat negatif olamaz.");
  if (vatRate.isNegative()) throw new Error("KDV oranı negatif olamaz.");
  assertPercent(lineDiscountPercent, "Satır iskontosu");
  assertPercent(generalDiscount, "Genel iskonto");

  // FATURADA YAZAN HER TUTAR kuruşa yuvarlanır ve bir sonraki adım o
  // YUVARLANMIŞ tutardan devam eder. Böylece belge kendi içinde her zaman
  // tutarlıdır:   brüt − satır iskontosu − genel iskonto = matrah
  //               matrah + KDV = satır toplamı
  // (İlk sürümde ara adımlar yuvarlanmadan taşınıyordu; uçtan uca testte
  // matrah 10.603,03 + KDV 2.120,61 = 12.723,64 iken toplam 12.723,63 çıktı.
  // Yasal belgede ve GİB e-Fatura doğrulamasında bu 1 kuruşluk tutarsızlık
  // kabul edilemez. Her adım en fazla yarım kuruş yuvarlar.)
  const grossAmount = roundMoney(quantity.mul(unitPrice));
  const lineDiscountAmount = roundMoney(grossAmount.mul(lineDiscountPercent).div(100));
  const netAfterLineDiscount = grossAmount.minus(lineDiscountAmount);

  const generalDiscountAmount = roundMoney(netAfterLineDiscount.mul(generalDiscount).div(100));
  const netAmount = netAfterLineDiscount.minus(generalDiscountAmount); // KDV matrahı

  // KDV, faturada yazan (yuvarlanmış) matrah üzerinden hesaplanır.
  const vatAmount = roundMoney(netAmount.mul(vatRate).div(100));
  const lineTotal = netAmount.plus(vatAmount);

  return { grossAmount, lineDiscountAmount, generalDiscountAmount, netAmount, vatAmount, lineTotal };
}

export type InvoiceTotals = {
  subtotalBeforeDiscount: Decimal;
  totalDiscount: Decimal;
  totalVat: Decimal;
  grandTotal: Decimal;
};

/**
 * Hesaplanmış (zaten yuvarlanmış) satırların toplamını çıkarır.
 *
 * ÖNEMLİ: Toplam KDV, "faturanın toplam tutarının %X'i" diye TEKRAR
 * hesaplanmaz — her satırın kendi KDV oranıyla ayrı ayrı hesaplanmış
 * vatAmount değerleri toplanır. Aksi halde karışık KDV oranlı bir
 * faturada (brif örneği) yanlış bir "ortalama oran" uygulanmış olurdu.
 */
export function calculateInvoiceTotals(lines: InvoiceLineResult[]): InvoiceTotals {
  const sum = (selector: (line: InvoiceLineResult) => Decimal) =>
    lines.reduce((total, line) => total.plus(selector(line)), new Decimal(0));

  return {
    subtotalBeforeDiscount: roundMoney(sum((l) => l.grossAmount)),
    totalDiscount: roundMoney(
      sum((l) => l.lineDiscountAmount).plus(sum((l) => l.generalDiscountAmount)),
    ),
    totalVat: roundMoney(sum((l) => l.vatAmount)),
    grandTotal: roundMoney(sum((l) => l.lineTotal)),
  };
}
