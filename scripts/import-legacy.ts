// Komut satırından eski veri aktarımı:
//   npm run import:legacy                      (varsayılan: data/demirtas_eski_kayitlar.xlsx)
//   npm run import:legacy -- yol/dosya.xlsx
//
// Web arayüzündeki "Veri Aktarımı" ekranıyla AYNI kodu (src/server/import/apply.ts)
// çalıştırır ve raporu docs/aktarim-raporu.md dosyasına yazar. Tekrar
// çalıştırmak güvenlidir: değişmemiş satırlar atlanır, kayıtlar çoğalmaz.
import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { runLegacyImport } from "../src/server/import/apply";
import { buildMarkdownReport } from "../src/server/import/report";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  const filePath = process.argv[2] ?? "data/demirtas_eski_kayitlar.xlsx";
  const file = await readFile(filePath);

  // Aktarımı patron adına kaydediyoruz (işlem kaydında "kim" sorusunun cevabı).
  const patron = await db.user.findFirst({ where: { role: "PATRON", isActive: true } });
  if (!patron) throw new Error("Patron kullanıcısı yok; önce `npm run db:seed` çalıştırın.");

  const summary = await runLegacyImport(db, {
    buffer: file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer,
    fileName: path.basename(filePath),
    userId: patron.id,
  });

  const reportPath = "docs/aktarim-raporu.md";
  // Hiçbir satır yazılmadıysa (hepsi değişmemiş/atlandı) mevcut raporu EZMİYORUZ:
  // teslimdeki anlamlı rapor, "her şey atlandı" diyen bir raporla değişmesin.
  const written = summary.imported + summary.corrected + summary.warning;
  if (written > 0) {
    await writeFile(reportPath, await buildMarkdownReport(db, summary.batchId), "utf8");
  }

  console.log("Aktarım tamamlandı:");
  console.table({
    Aktarıldı: summary.imported,
    "Düzeltilerek aktarıldı": summary.corrected,
    "Aktarıldı, kontrol gerekli": summary.warning,
    Aktarılamadı: summary.failed,
    "Değişmemiş, atlandı": summary.skipped,
    Toplam: summary.total,
  });
  console.log(
    written > 0
      ? `Rapor: ${reportPath}`
      : `Değişiklik yok; ${reportPath} korunuyor. Bu çalıştırmanın raporu web arayüzünde (Veri Aktarımı).`,
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
