// Her senaryo demirtas_eski_kayitlar.xlsx'teki gerçek bir tuzağın küçültülmüş kopyasıdır.
import { describe, expect, it } from "vitest";
import { emptyExistingState, planParties, planProducts, type SourceRow } from "./plan";
import type { Cell } from "./parsers";

let rowCounter = 1;
function party(cells: Record<string, Cell>): SourceRow {
  return {
    rowNumber: ++rowCounter,
    cells: { Tipi: "Müşteri", "B/A": "B", Döviz: "TL", İl: "Sivas", Telefon: "0532 981 00 38", ...cells },
  };
}
function product(cells: Record<string, Cell>): SourceRow {
  return {
    rowNumber: ++rowCounter,
    cells: { Kategori: "Hırdavat", Birim: "Adet", KDV: "%20", "Alış Fiyatı": "10", "Satış Fiyatı": "12", "Merkez Depo": 5, "OSB Depo": 5, ...cells },
  };
}

describe("planParties — mükerrer ve kod kuralları", () => {
  it("aynı VKN'li eski kaydı aktarmaz, asıl kaydı (120.01) korur ve bakiyeyi rapora yazar", () => {
    const plan = planParties(
      [
        party({ "Cari Kodu": "120.01.196", Ünvan: "Başaran Taahhüt Ltd. Şti.", "VKN / TCKN": "1304021325", "Açılış Bakiyesi": "29.774,98" }),
        party({ Ünvan: "BASARAN TAAHHÜT LTD STI", "VKN / TCKN": "1304021325", "Açılış Bakiyesi": "16.612,19 TL", Not: "eski sistemden" }),
      ],
      emptyExistingState(),
    );
    expect(plan[0].status).not.toBe("FAILED");
    expect(plan[0].data?.code).toBe("120.01.196");
    expect(plan[1].status).toBe("FAILED");
    expect(plan[1].reasons[0]).toMatch(/Mükerrer.*16\.612,19 borç.*aktarılmadı/);
  });

  it("120.09 eski kodlu satır yerine 120.01 kodlu satırı asıl kabul eder (satır sırası farketmez)", () => {
    const plan = planParties(
      [
        party({ "Cari Kodu": "120.09.799", Ünvan: "Karakaya İzolasyon", "VKN / TCKN": "2426302519" }),
        party({ "Cari Kodu": "120.01.045", Ünvan: "Karakaya İzolasyon San. ve Tic. A.Ş.", "VKN / TCKN": "2426302519" }),
      ],
      emptyExistingState(),
    );
    expect(plan[0].status).toBe("FAILED");
    expect(plan[1].data?.code).toBe("120.01.045");
  });

  it("aynı kodu kullanan iki FARKLI firmadan ikincisine serideki boş kodu verir", () => {
    const plan = planParties(
      [
        party({ "Cari Kodu": "120.01.247", Ünvan: "Uysal İzolasyon A.Ş.", "VKN / TCKN": "6537999345" }),
        party({ "Cari Kodu": "120.01.247", Ünvan: "Süleyman Kara - Kara Tesisat", "VKN / TCKN": "61018909532" }),
      ],
      emptyExistingState(),
    );
    expect(plan[0].data?.code).toBe("120.01.247");
    expect(plan[1].data?.code).toBe("120.01.248");
    expect(plan[1].status).toBe("CORRECTED");
  });

  it("kodsuz satıra, veritabanında aynı VKN ile kayıt varsa o kodu verir (tekrar çalıştırmada çoğalmaz)", () => {
    const existing = emptyExistingState();
    existing.partyCodes.add("120.01.300");
    existing.partyCodeByTaxId.set("3685210357", "120.01.300");
    const plan = planParties([party({ Ünvan: "Yıldırım Yapı Market A.Ş.", "VKN / TCKN": "3685210357" })], existing);
    expect(plan[0].data?.code).toBe("120.01.300");
  });

  it("tedarikçi tipli kodsuz satıra 320.01 serisinden kod verir", () => {
    const plan = planParties(
      [party({ Ünvan: "Çelik Elektrik A.Ş.", Tipi: "TEDARİKÇİ", "VKN / TCKN": "7318547507" })],
      emptyExistingState(),
    );
    expect(plan[0].data?.code).toBe("320.01.001");
  });

  it("tipi kod serisiyle çelişirse hem müşteri hem tedarikçi aktarır", () => {
    const plan = planParties(
      [party({ "Cari Kodu": "120.01.010", Ünvan: "X Ltd.", Tipi: "tedarikci", "VKN / TCKN": "7279206511" })],
      emptyExistingState(),
    );
    expect(plan[0].data?.type).toBe("BOTH");
    expect(plan[0].status).toBe("WARNING");
  });
});

describe("planParties — bakiye ve iş kuralları", () => {
  const one = (cells: Record<string, Cell>) =>
    planParties([party({ "Cari Kodu": "120.01.001", Ünvan: "Test A.Ş.", "VKN / TCKN": "7279206511", ...cells })], emptyExistingState())[0];

  it("açılış bakiyesini 31.12.2025 vadeli tek hareket olarak hazırlar", () => {
    const row = one({ "Açılış Bakiyesi": "16.650,41", "Son İşlem Tarihi": "17.08.2025" });
    expect(row.data?.opening).toEqual({ direction: "DEBIT", amount: "16650.41", dueDate: new Date(Date.UTC(2025, 7, 17)) });
    expect(row.status).toBe("IMPORTED");
  });

  it("eksi yazılmış borç bakiyesini alacak olarak aktarır ve uyarır", () => {
    const row = one({ "Açılış Bakiyesi": "-18.390,45", "B/A": "B" });
    expect(row.data?.opening?.direction).toBe("CREDIT");
    expect(row.data?.opening?.amount).toBe("18390.45");
    expect(row.status).toBe("WARNING");
  });

  it("B/A boşsa müşteri için borç kabul eder", () => {
    const row = one({ "Açılış Bakiyesi": "29.865,59", "B/A": null });
    expect(row.data?.opening?.direction).toBe("DEBIT");
    expect(row.status).toBe("CORRECTED");
  });

  it('"yaklaşık 15 bin" bakiyeyi aktarmaz ama cariyi aktarır', () => {
    const row = one({ "Açılış Bakiyesi": "yaklaşık 15 bin" });
    expect(row.data?.opening).toBeNull();
    expect(row.status).toBe("WARNING");
  });

  it("konkordato notu sipariş blokesi, peşin notu sıfır risk limiti olur", () => {
    expect(one({ Not: "Konkordato ilan etti, mal verme!" }).data?.isOrderBlocked).toBe(true);
    expect(one({ Not: "Peşin çalış", "Risk Limiti": "50.000" }).data?.riskLimit).toBe("0");
  });

  it('"limitsiz" risk limiti tanımsız (null) kalır; "25 bin" 25000 olur', () => {
    expect(one({ "Risk Limiti": "limitsiz" }).data?.riskLimit).toBeNull();
    const row = one({ "Risk Limiti": "25 bin" });
    expect(row.data?.riskLimit).toBe("25000");
    expect(row.status).toBe("CORRECTED");
  });

  it("kapalı hesabı pasif aktarır", () => {
    expect(one({ Not: "KAPANDI - kullanma" }).data?.isActive).toBe(false);
  });

  it("EUR cariyi EUR olarak aktarır", () => {
    expect(one({ Döviz: "€", Tipi: "T", "Cari Kodu": "320.01.003" }).data?.currency).toBe("EUR");
  });

  it("önceki aktarımda aynen aktarılmış satırı atlar", () => {
    const first = one({});
    const existing = emptyExistingState();
    existing.importedHashes.add(first.hash);
    const again = planParties(
      [{ rowNumber: 999, cells: { ...party({}).cells, "Cari Kodu": "120.01.001", Ünvan: "Test A.Ş.", "VKN / TCKN": "7279206511" } }],
      existing,
    )[0];
    expect(again.status).toBe("SKIPPED_DUPLICATE");
    expect(again.data).toBeNull();
  });
});

describe("planProducts", () => {
  it("torba ürünün stoğunu kg'a çevirir", () => {
    const [row] = planProducts(
      [product({ "Stok Kodu": "CMN-0001", "Ürün Adı": "Çimento 50 kg", Kategori: "Çimento", Birim: "TORBA", "Birim Çevrim": "1 torba = 50 kg", "Merkez Depo": 230, "OSB Depo": 98, "Kritik Stok": 50 })],
      emptyExistingState(),
    );
    expect(row.data).toMatchObject({ baseUnit: "KG", salesUnit: "TORBA", unitsPerSalesUnit: "50", criticalStockLevel: "2500" });
    expect(row.data?.openingStock).toEqual({ MERKEZ: "11500", OSB: "4900" });
  });

  it("ton ile alınıp kg ile satılan demirde alış birimini ton tanımlar", () => {
    const [row] = planProducts(
      [product({ "Stok Kodu": "DMR-0001", "Ürün Adı": "İnşaat Demiri Ø8", Kategori: "İnşaat Demiri", Birim: "kg", "Birim Çevrim": "1 ton = 1000 kg", "Merkez Depo": 27040 })],
      emptyExistingState(),
    );
    expect(row.data).toMatchObject({ baseUnit: "KG", salesUnit: "KG", purchaseUnit: "TON", unitsPerPurchaseUnit: "1000" });
    expect(row.data?.openingStock.MERKEZ).toBe("27040");
  });

  it("çevrimsiz torbada ağırlığı ürün adından alır", () => {
    const [row] = planProducts(
      [product({ "Stok Kodu": "HRC-0001", "Ürün Adı": "Kara Sıva Alçısı 35 kg", Kategori: "Harç ve Yapıştırıcı", Birim: "trb" })],
      emptyExistingState(),
    );
    expect(row.data?.unitsPerSalesUnit).toBe("35");
    expect(row.status).toBe("CORRECTED");
  });

  it("çakışan stok kodunu kategorisiyle uyan ürüne bırakır, diğerine yeni kod verir", () => {
    const plan = planProducts(
      [
        product({ "Stok Kodu": "CMN-0005", "Ürün Adı": "Çimento A", Kategori: "Çimento" }),
        product({ "Stok Kodu": "CMN-0006", "Ürün Adı": "Çimento B", Kategori: "Çimento" }),
        product({ "Stok Kodu": "ELK-0001", "Ürün Adı": "Kablo", Kategori: "Elektrik" }),
        product({ "Stok Kodu": "CMN-0006", "Ürün Adı": "Sigorta Kutusu 12'li", Kategori: "Elektrik" }),
      ],
      emptyExistingState(),
    );
    expect(plan[1].data?.code).toBe("CMN-0006");
    expect(plan[3].data?.code).toBe("ELK-0002");
    expect(plan[3].reasons[0]).toMatch(/çakışıyor/);
  });

  it("KDV dahil fiyatı hariçe çevirir ve %18'i %20 yapar", () => {
    const [row] = planProducts(
      [product({ "Stok Kodu": "DMR-0004", "Ürün Adı": "Demir Ø14", "Satış Fiyatı": "33,60 KDV dahil", "Alış Fiyatı": "24,76", KDV: "%18" })],
      emptyExistingState(),
    );
    expect(row.data?.vatRate).toBe(20);
    expect(row.data?.listPrice).toBe("28");
    expect(row.status).toBe("CORRECTED");
  });

  it("eksi stoğu 0 alır, satış fiyatı alıştan düşükse uyarır", () => {
    const [row] = planProducts(
      [product({ "Stok Kodu": "BOY-0020", "Ürün Adı": "Boya", "OSB Depo": -73, "Alış Fiyatı": "26,33", "Satış Fiyatı": "18,53" })],
      emptyExistingState(),
    );
    expect(row.data?.openingStock.OSB).toBe("0");
    expect(row.status).toBe("WARNING");
    expect(row.reasons.join(" ")).toMatch(/alış fiyatının/);
  });

  it("birimi tanınmayan ürünü aktarmaz", () => {
    const [row] = planProducts([product({ "Stok Kodu": "X-1", "Ürün Adı": "X", Birim: "şişe" })], emptyExistingState());
    expect(row.status).toBe("FAILED");
  });
});
