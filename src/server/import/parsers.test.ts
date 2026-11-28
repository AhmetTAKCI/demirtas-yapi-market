// Test girdileri demirtas_eski_kayitlar.xlsx dosyasındaki GERÇEK hücre değerleridir.
import { describe, expect, it } from "vitest";
import {
  companyKey,
  fold,
  kgFromName,
  parseBalanceSide,
  parseBarcode,
  parseCategory,
  parseCity,
  parseConversion,
  parseCurrency,
  parseDate,
  parseEmail,
  parseNoteFlags,
  parseNumber,
  parsePartyType,
  parsePhone,
  parseSalesperson,
  parseStockQuantity,
  parseTaxId,
  parseUnit,
  parseVat,
} from "./parsers";

function num(cell: string | number) {
  const result = parseNumber(cell);
  if (!result.ok) throw new Error(result.reason);
  return result.value?.toString() ?? null;
}

describe("parseNumber", () => {
  it.each([
    ["150.000,00", "150000"],
    ["₺49.745,87", "49745.87"],
    ["115101.47", "115101.47"],
    ["50.000", "50000"], // tek nokta + 3'lü grup = binlik
    ["84.19", "84.19"], // tek nokta, 3'lü değil = ondalık
    ["172,30", "172.3"],
    ["224.164,61 TL", "224164.61"],
    ["75.000 TL", "75000"],
    ["-18.390,45", "-18390.45"],
    [125081.7, "125081.7"],
  ])("%s -> %s (biçim farkı, düzeltme sayılmaz)", (input, expected) => {
    const result = parseNumber(input);
    expect(result.ok && result.value?.toString()).toBe(expected);
    expect(result.ok && result.issues).toEqual([]);
  });

  it('"25 bin" sayıya çevrilir ve düzeltme olarak raporlanır', () => {
    const result = parseNumber("25 bin");
    expect(result.ok && result.value?.toString()).toBe("25000");
    expect(result.ok && result.issues[0].level).toBe("CORRECTED");
  });

  it("parantez içindeki not ayrılır", () => {
    const result = parseNumber("4.500 (ödeme sözü var)");
    expect(result.ok && result.value?.toString()).toBe("4500");
    expect(result.ok && result.note).toBe("ödeme sözü var");
  });

  it('"KDV dahil" ibaresini işaretler', () => {
    const result = parseNumber("33,44 KDV dahil");
    expect(result.ok && result.vatIncluded).toBe(true);
    expect(result.ok && result.value?.toString()).toBe("33.44");
  });

  it('"+ KDV" (hariç) ibaresini temizler', () => {
    expect(num("152,50 + KDV")).toBe("152.5");
  });

  it('"yaklaşık 15 bin" gibi kesin olmayan tutarı reddeder', () => {
    expect(parseNumber("yaklaşık 15 bin").ok).toBe(false);
  });

  it("tire ve boş hücre boş değer döner", () => {
    expect(num("-")).toBeNull();
  });

  it.each([["12,500,00", "12500"], ["1.250.50", "1250.5"]])(
    'kuralsız "%s" yazımını okur ama uyarıyla işaretler',
    (input, expected) => {
      const result = parseNumber(input);
      expect(result.ok && result.value?.toString()).toBe(expected);
      expect(result.ok && result.issues[0].level).toBe("WARNING");
    },
  );

  it('"(kdv hariç)" notunu düzeltme saymadan atar', () => {
    const result = parseNumber("120,00 (kdv hariç)");
    expect(result.ok && result.value?.toString()).toBe("120");
    expect(result.ok && result.issues).toEqual([]);
  });
});

describe("parseDate", () => {
  const iso = (cell: string | Date) => parseDate(cell).value?.toISOString().slice(0, 10) ?? null;

  it.each([
    ["05.10.2025", "2025-10-05"],
    ["17/10/25", "2025-10-17"],
    ["5.3.2025", "2025-03-05"],
    ["25-10-2025", "2025-10-25"],
    ["2025-12-14", "2025-12-14"],
  ])("%s -> %s", (input, expected) => {
    expect(iso(input)).toBe(expected);
  });

  it("31 Şubat gibi var olmayan tarihi 3 Mart'a taşırmaz, reddeder", () => {
    const result = parseDate("31.02.2025");
    expect(result.value).toBeNull();
    expect(result.issue?.level).toBe("WARNING");
  });

  it('"10/13/2025" gibi ancak ay/gün olarak anlamlı tarihi ABD biçimiyle okur', () => {
    const result = parseDate("10/13/2025");
    expect(result.value?.toISOString().slice(0, 10)).toBe("2025-10-13");
    expect(result.issue?.level).toBe("CORRECTED");
  });

  it("belirsiz tarihi (05/10/25) Türkçe sırayla, düzeltme saymadan okur", () => {
    expect(parseDate("05/10/25")).toEqual({ value: new Date(Date.UTC(2025, 9, 5)), issue: null });
  });

  it('"geçen yıl" ifadesini reddeder', () => {
    expect(parseDate("geçen yıl").value).toBeNull();
  });
});

describe("parseTaxId", () => {
  it("geçerli VKN ve TCKN'yi kabul eder", () => {
    expect(parseTaxId("7279206511")).toEqual({ value: "7279206511", issue: null });
    expect(parseTaxId("33917170214").issue).toBeNull();
  });

  it("Excel'in düşürdüğü baştaki sıfırı geri ekler", () => {
    const result = parseTaxId(371606023);
    expect(result.value).toBe("0371606023");
    expect(result.issue?.level).toBe("CORRECTED");
  });

  it("kontrol hanesi tutmayan numarayı uyarıyla aktarır", () => {
    // Geçerli 7279206511'in son hanesi bozuldu.
    expect(parseTaxId("7279206512").issue?.level).toBe("WARNING");
  });
});

describe("cari alanları", () => {
  it.each(["musteri", "M", "Müşteri", "MÜŞTERİ"])("%s -> müşteri", (v) => {
    expect(parsePartyType(v)).toBe("CUSTOMER");
  });
  it.each(["T", "tedarikci", "Tedarikçi", "TEDARİKÇİ"])("%s -> tedarikçi", (v) => {
    expect(parsePartyType(v)).toBe("SUPPLIER");
  });

  it.each(["Borç", "b", "B", "borçlu"])("%s -> borç", (v) => {
    expect(parseBalanceSide(v)).toBe("DEBIT");
  });
  it.each(["A", "alacaklı", "Alacak"])("%s -> alacak", (v) => {
    expect(parseBalanceSide(v)).toBe("CREDIT");
  });
  it("tire yön bilgisi vermez", () => {
    expect(parseBalanceSide("-")).toBeNull();
  });

  it.each([["TL", "TRY"], ["₺", "TRY"], ["TRY", "TRY"], ["€", "EUR"], ["EUR", "EUR"], ["Euro", "EUR"]])(
    "döviz %s -> %s",
    (input, expected) => {
      expect(parseCurrency(input).value).toBe(expected);
    },
  );

  it.each(["SIVAS", "sivas", "Sıvas"])("il %s -> Sivas", (v) => {
    expect(parseCity(v).value).toBe("Sivas");
  });

  it.each(["0543-078-73-41", "(0346) 223 82 43", "905339731796", "0 (535) 557 25 16"])(
    "telefon %s tek biçime gelir",
    (v) => {
      expect(parsePhone(v).value).toMatch(/^0\d{3} \d{3} \d{2} \d{2}$/);
    },
  );

  it("çift @ içeren e-postayı aktarmaz", () => {
    const result = parseEmail("muhasebe@@yapi.com");
    expect(result.value).toBeNull();
    expect(result.issue?.level).toBe("WARNING");
  });

  it.each([["E. Doğan", "Emre Doğan"], ["MEHMET", "Mehmet Kaya"], ["Ahmet Y.", "Ahmet Yılmaz"], ["SERKAN ÖZTÜRK", "Serkan Öztürk"]])(
    "satışçı %s -> %s",
    (input, expected) => {
      expect(parseSalesperson(input).value).toBe(expected);
    },
  );

  it("işten ayrılan satışçıyı atamaz, uyarır", () => {
    const result = parseSalesperson("Hakan Bey (ayrıldı)");
    expect(result.value).toBeNull();
    expect(result.issue?.level).toBe("WARNING");
  });

  it("notlardan iş kurallarını çıkarır", () => {
    expect(parseNoteFlags("Konkordato ilan etti, mal verme!").orderBlocked).toBe(true);
    expect(parseNoteFlags("KAPANDI - kullanma").closed).toBe(true);
    expect(parseNoteFlags("kapalı hesap").closed).toBe(true);
    expect(parseNoteFlags("Peşin çalış").cashOnly).toBe(true);
    expect(parseNoteFlags("Çek ile çalışır")).toEqual({
      orderBlocked: false, closed: false, cashOnly: false, duplicateHint: false, legacyHint: false,
    });
  });

  it("hukuki ekleri yok sayarak aynı firmayı eşleştirir", () => {
    expect(companyKey("Başaran Taahhüt Ltd. Şti.")).toBe(companyKey("BASARAN TAAHHÜT LTD STI"));
    expect(companyKey("Kaya Nalbur (eski kayıt)")).toBe(companyKey("KAYA NALBUR LTD. ŞTI."));
    // "A.Ş." noktalarından bölünüp "a s" artığı bırakmamalı.
    expect(companyKey("Uysal İzolasyon A.Ş.")).toBe("uysal izolasyon");
    expect(companyKey("Uysal İzolasyon Ltd.")).toBe("uysal izolasyon");
  });
});

describe("ürün alanları", () => {
  it.each([["trb", "TORBA"], ["kilo", "KG"], ["ad.", "ADET"], ["kt", "KUTU"], ["m²", "M2"], ["mt", "METRE"], ["pk", "PAKET"]])(
    "birim %s -> %s",
    (input, expected) => {
      expect(parseUnit(input)).toBe(expected);
    },
  );

  it("çevrim ifadesini okur", () => {
    const result = parseConversion("1 kutu = 1,44 m²");
    expect(result?.from).toBe("KUTU");
    expect(result?.to).toBe("M2");
    expect(result?.factor.toString()).toBe("1.44");
  });

  it("anlamsız çevrimi yok sayar", () => {
    expect(parseConversion("torba")).toBeNull();
  });

  it("ürün adından torba ağırlığını çıkarır", () => {
    expect(kgFromName("Kara Sıva Alçısı 35 kg")?.toString()).toBe("35");
  });

  it.each([["%20", 20], ["20", 20], [20, 20], ["0,20", 20], ["%10", 10], ["%1", 1]])("KDV %s -> %d", (input, expected) => {
    expect(parseVat(input)).toEqual({ value: expected, issue: null });
  });

  it("eski %18 KDV'yi %20'ye taşır ve raporlar", () => {
    const result = parseVat("%18");
    expect(result.value).toBe(20);
    expect(result.issue?.level).toBe("CORRECTED");
  });

  it("eksi stoğu 0 alır ve sayım ister", () => {
    const result = parseStockQuantity(-73, "OSB");
    expect(result.value.toString()).toBe("0");
    expect(result.issue?.level).toBe("WARNING");
  });

  it('"bitti" stoğu 0 kabul eder', () => {
    expect(parseStockQuantity("bitti", "OSB").value.toString()).toBe("0");
  });

  it("bilimsel gösterime dönmüş barkodu aktarmaz", () => {
    expect(parseBarcode("8,60E+12").value).toBeNull();
  });

  it("kategori yazımlarını birleştirir", () => {
    expect(parseCategory("İNŞAAT DEMIRI")).toBe("İnşaat Demiri");
    expect(parseCategory("i̇nşaat demiri")).toBe("İnşaat Demiri");
    expect(fold("HIRDAVAT")).toBe(fold("hırdavat"));
  });
});
