// CARİ EKSTRE PDF'İ (Modül 02 — brif: "PDF olarak indirilebilen cari ekstre").
//
// pdfkit ile sunucu tarafında üretilir. Font olarak DejaVu Sans gömülür:
// PDF'in standart fontları (Helvetica vb.) ş, ğ, ı, İ harflerini içermez ve
// Türkçe metin bozuk çıkar. Font dosyaları repodadır (src/server/pdf/fonts,
// lisansı yanında); canlı sunucuda node_modules'a bağımlı olmasın diye.
//
// Ekstre teamülü: bakiye mutlak değerle yazılır, yanına (B) = cari bize borçlu,
// (A) = cari alacaklı (biz borçluyuz) eklenir.
import path from "node:path";
import PDFDocument from "pdfkit";
import Decimal from "decimal.js";
import type { Statement } from "@/server/calc/ledger";

const FONT_DIR = path.join(process.cwd(), "src", "server", "pdf", "fonts");
const REGULAR = path.join(FONT_DIR, "DejaVuSans.ttf");
const BOLD = path.join(FONT_DIR, "DejaVuSans-Bold.ttf");

const MARGIN = 40;
const PAGE_BOTTOM = 842 - 60; // A4 yüksekliği (pt) − alt bilgi payı
const ROW_HEIGHT = 16;

// Sütunlar: x konumu ve genişlik (A4 genişliği 595pt, kenar payı 40'ar).
const COLS = {
  date: { x: MARGIN, w: 58 },
  due: { x: MARGIN + 58, w: 58 },
  desc: { x: MARGIN + 116, w: 170 },
  debit: { x: MARGIN + 286, w: 75 },
  credit: { x: MARGIN + 361, w: 75 },
  balance: { x: MARGIN + 436, w: 79 },
};

const money = (v: Decimal.Value) =>
  new Decimal(v).toNumber().toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const balanceText = (v: Decimal) =>
  v.isZero() ? "0,00" : `${money(v.abs())} ${v.gt(0) ? "(B)" : "(A)"}`;
// Ekstredeki tüm tarihler TAKVİM GÜNÜDÜR ve UTC gece yarısı olarak saklanır
// (bkz. tcmb.ts istanbulToday). İstanbul saatine çevirmek, gün sonu
// (23:59 UTC) değerlerini ertesi güne kaydırır; bu yüzden UTC biçimlenir.
const dateText = (d: Date | null) => (d ? d.toLocaleDateString("tr-TR", { timeZone: "UTC" }) : "");

export type StatementPdfInput = {
  party: {
    code: string;
    name: string;
    taxId: string | null;
    taxOffice: string | null;
    city: string | null;
    district: string | null;
    phone: string | null;
    currency: string;
  };
  statement: Statement;
  from: Date | null;
  to: Date | null;
  today: Date; // İstanbul takvim günü (bitiş tarihi verilmediğinde kullanılır)
  describe: (kind: string) => string;
};

export function renderStatementPdf(input: StatementPdfInput): Promise<Buffer> {
  const { party, statement, from, to } = input;
  // `font` seçeneği varsayılan Helvetica'nın hiç yüklenmemesini sağlar.
  const doc = new PDFDocument({ size: "A4", margin: MARGIN, font: REGULAR, bufferPages: true });
  doc.registerFont("regular", REGULAR);
  doc.registerFont("bold", BOLD);

  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  // --- Başlık -----------------------------------------------------------------
  doc.font("bold").fontSize(14).fillColor("#0f172a").text("Demirtaş Yapı Market", MARGIN, MARGIN);
  doc.font("regular").fontSize(9).fillColor("#475569").text("Sivas · İnşaat malzemesi ve hırdavat toptan satış");
  doc.font("bold").fontSize(12).fillColor("#0f172a").text("CARİ HESAP EKSTRESİ", MARGIN, MARGIN, { align: "right" });
  const period = `${from ? dateText(from) : "Başlangıç"} – ${dateText(to ?? input.today)}`;
  doc.font("regular").fontSize(9).fillColor("#475569").text(`Dönem: ${period}`, { align: "right" });
  doc.text(`Para birimi: ${party.currency === "EUR" ? "Euro (EUR)" : "Türk Lirası (TL)"}`, { align: "right" });

  // --- Cari bilgileri ----------------------------------------------------------
  let y = MARGIN + 62;
  doc.rect(MARGIN, y, 515, 58).fillAndStroke("#f8fafc", "#e2e8f0");
  doc.fillColor("#0f172a").font("bold").fontSize(10).text(`${party.code} — ${party.name}`, MARGIN + 10, y + 8, { width: 495 });
  doc.font("regular").fontSize(9).fillColor("#334155");
  doc.text(
    [party.taxId ? `VKN/TCKN: ${party.taxId}` : null, party.taxOffice ? `Vergi Dairesi: ${party.taxOffice}` : null]
      .filter(Boolean).join("   ") || "VKN/TCKN: —",
    MARGIN + 10, y + 24,
  );
  doc.text(
    [[party.district, party.city].filter(Boolean).join(" / "), party.phone ? `Tel: ${party.phone}` : null]
      .filter(Boolean).join("   ") || " ",
    MARGIN + 10, y + 38,
  );
  y += 74;

  // --- Tablo -------------------------------------------------------------------
  const header = () => {
    doc.rect(MARGIN, y, 515, ROW_HEIGHT + 2).fill("#0f172a");
    doc.fillColor("#ffffff").font("bold").fontSize(8);
    doc.text("Tarih", COLS.date.x + 4, y + 5, { width: COLS.date.w - 4 });
    doc.text("Vade", COLS.due.x + 4, y + 5, { width: COLS.due.w - 4 });
    doc.text("Açıklama", COLS.desc.x + 4, y + 5, { width: COLS.desc.w - 4 });
    doc.text("Borç", COLS.debit.x, y + 5, { width: COLS.debit.w - 4, align: "right" });
    doc.text("Alacak", COLS.credit.x, y + 5, { width: COLS.credit.w - 4, align: "right" });
    doc.text("Bakiye", COLS.balance.x, y + 5, { width: COLS.balance.w - 4, align: "right" });
    y += ROW_HEIGHT + 2;
  };

  let zebra = false;
  const row = (cells: { date?: string; due?: string; desc: string; debit?: string; credit?: string; balance: string }, bold = false) => {
    if (y + ROW_HEIGHT > PAGE_BOTTOM) {
      doc.addPage();
      y = MARGIN;
      header();
    }
    if (zebra) doc.rect(MARGIN, y, 515, ROW_HEIGHT).fill("#f1f5f9");
    zebra = !zebra;
    doc.fillColor("#0f172a").font(bold ? "bold" : "regular").fontSize(8);
    const opts = { lineBreak: false, ellipsis: true } as const;
    doc.text(cells.date ?? "", COLS.date.x + 4, y + 4, { width: COLS.date.w - 4, ...opts });
    doc.text(cells.due ?? "", COLS.due.x + 4, y + 4, { width: COLS.due.w - 4, ...opts });
    doc.text(cells.desc, COLS.desc.x + 4, y + 4, { width: COLS.desc.w - 8, ...opts });
    doc.text(cells.debit ?? "", COLS.debit.x, y + 4, { width: COLS.debit.w - 4, align: "right", ...opts });
    doc.text(cells.credit ?? "", COLS.credit.x, y + 4, { width: COLS.credit.w - 4, align: "right", ...opts });
    doc.text(cells.balance, COLS.balance.x, y + 4, { width: COLS.balance.w - 4, align: "right", ...opts });
    y += ROW_HEIGHT;
  };

  header();
  row({ desc: "Devreden bakiye", balance: balanceText(statement.openingBalance) }, true);
  for (const line of statement.lines) {
    row({
      date: dateText(line.transactionDate),
      due: dateText(line.dueDate),
      desc: input.describe(line.kind),
      debit: line.debit.isZero() ? "" : money(line.debit),
      credit: line.credit.isZero() ? "" : money(line.credit),
      balance: balanceText(line.runningBalance),
    });
  }
  if (statement.lines.length === 0) row({ desc: "Bu dönemde hareket yok", balance: "" });

  // Toplam satırı
  y += 2;
  doc.moveTo(MARGIN, y).lineTo(MARGIN + 515, y).strokeColor("#0f172a").lineWidth(0.8).stroke();
  zebra = false;
  row({
    desc: "Toplam / dönem sonu bakiyesi",
    debit: money(statement.totalDebit),
    credit: money(statement.totalCredit),
    balance: balanceText(statement.closingBalance),
  }, true);

  // --- Mutabakat notu ----------------------------------------------------------
  if (y + 60 > PAGE_BOTTOM) {
    doc.addPage();
    y = MARGIN;
  }
  y += 14;
  doc.font("regular").fontSize(8).fillColor("#475569").text(
    `Kayıtlarımıza göre ${dateText(to ?? input.today)} itibarıyla bakiyeniz ${balanceText(statement.closingBalance)} ` +
      `${party.currency === "EUR" ? "EUR" : "TL"}'dir. (B): bize borçlu, (A): alacaklı. ` +
      "Bu bakiye ile mutabık değilseniz, farkı gösteren ekstrenizi 15 gün içinde tarafımıza iletmenizi rica ederiz.",
    MARGIN, y, { width: 515 },
  );

  // --- Sayfa altı (tüm sayfalara) ---------------------------------------------
  const range = doc.bufferedPageRange();
  const printedAt = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    // Alt bilgi alt kenar boşluğunun içine yazılır; boşluk sıfırlanmazsa
    // pdfkit metnin taştığını sanıp boş bir sayfa daha ekler.
    doc.page.margins.bottom = 0;
    doc.font("regular").fontSize(7).fillColor("#94a3b8").text(
      `Oluşturma: ${printedAt}   ·   Sayfa ${i + 1} / ${range.count}`,
      MARGIN, 842 - 40, { width: 515, align: "center", lineBreak: false },
    );
  }

  doc.end();
  return done;
}
