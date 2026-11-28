// Aktarım raporunun dışa aktarımı: Markdown (repoya/teslime konur) ve CSV
// (muhasebe Excel'de açıp filtreler). Teslim listesindeki "Veri aktarım raporu
// (aktarılan, düzeltilen ve aktarılamayan satırlar)" maddesinin karşılığı.
import type { PrismaClient } from "../../generated/prisma/client";

export const STATUS_LABELS: Record<string, string> = {
  IMPORTED: "Aktarıldı",
  CORRECTED: "Düzeltilerek aktarıldı",
  WARNING: "Aktarıldı, kontrol gerekli",
  FAILED: "Aktarılamadı",
  SKIPPED_DUPLICATE: "Değişmemiş, atlandı",
};

const STATUS_ORDER = ["FAILED", "WARNING", "CORRECTED", "IMPORTED", "SKIPPED_DUPLICATE"];

async function loadBatch(db: PrismaClient, batchId: string) {
  return db.importBatch.findUniqueOrThrow({
    where: { id: batchId },
    include: {
      startedBy: { select: { fullName: true } },
      rows: { orderBy: [{ sheetName: "asc" }, { rowNumber: "asc" }] },
    },
  });
}

function escapeMd(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

export async function buildMarkdownReport(db: PrismaClient, batchId: string): Promise<string> {
  const batch = await loadBatch(db, batchId);
  const lines: string[] = [];
  lines.push("# Veri Aktarım Raporu", "");
  lines.push(`- Kaynak dosya: \`${batch.sourceFile}\``);
  lines.push(`- Çalıştıran: ${batch.startedBy.fullName}`);
  lines.push(`- Tarih: ${batch.startedAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}`);
  lines.push(`- Aktarım no: \`${batch.id}\``, "");

  lines.push("## Özet", "", "| Durum | Cariler | Ürünler | Toplam |", "|---|---:|---:|---:|");
  for (const status of STATUS_ORDER) {
    const cari = batch.rows.filter((r) => r.status === status && r.sheetName === "Cariler").length;
    const urun = batch.rows.filter((r) => r.status === status && r.sheetName === "Ürünler").length;
    lines.push(`| ${STATUS_LABELS[status]} | ${cari} | ${urun} | ${cari + urun} |`);
  }
  lines.push(`| **Toplam** | ${batch.rows.filter((r) => r.sheetName === "Cariler").length} | ${batch.rows.filter((r) => r.sheetName === "Ürünler").length} | ${batch.rows.length} |`, "");

  lines.push(
    "Biçim farklılıkları (₺/TL eki, 1.234,56 ↔ 1234.56, büyük/küçük harf, fazla boşluk) düzeltme sayılmaz;",
    "değeri veya anlamı değiştiren her müdahale aşağıda gerekçesiyle listelenmiştir.",
    "",
  );

  for (const status of ["FAILED", "WARNING", "CORRECTED"]) {
    const rows = batch.rows.filter((r) => r.status === status);
    if (rows.length === 0) continue;
    lines.push(`## ${STATUS_LABELS[status]} (${rows.length})`, "", "| Sayfa | Satır | Kayıt | Gerekçe |", "|---|---:|---|---|");
    for (const row of rows) {
      lines.push(`| ${row.sheetName} | ${row.rowNumber} | ${escapeMd(row.sourceLabel)} | ${escapeMd(row.reasons.join("; "))} |`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

function csvCell(value: string | number): string {
  const text = String(value);
  // Formül enjeksiyonunu önle: =, +, -, @ ile başlayan hücre Excel'de formül sayılır.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function buildCsvReport(db: PrismaClient, batchId: string): Promise<string> {
  const batch = await loadBatch(db, batchId);
  const header = ["Sayfa", "Satır", "Kayıt", "Durum", "Gerekçe"];
  const body = batch.rows.map((r) =>
    [r.sheetName, r.rowNumber, r.sourceLabel, STATUS_LABELS[r.status] ?? r.status, r.reasons.join("; ")]
      .map(csvCell)
      .join(";"),
  );
  // Başındaki BOM, Excel'in dosyayı UTF-8 (Türkçe karakterlerle) açmasını sağlar;
  // ayırıcı ";" Türkçe Excel'in varsayılanıdır.
  return "﻿" + [header.map(csvCell).join(";"), ...body].join("\r\n");
}
