// Excel dosyasını okuyup sayfaları başlık -> hücre eşlemesine çevirir.
//
// exceljs kullanıyoruz: npm'deki "xlsx" (SheetJS) paketinin son yayınlanmış
// sürümünde bilinen güvenlik açıkları var ve düzeltmeler npm'e konmuyor.
//
// Bu dosya ve apply.ts "server-only" İÇE AKTARMAZ: aynı kod hem web arayüzünden
// (API rotası) hem de komut satırından (scripts/import-legacy.ts) çalışır;
// "server-only" düz Node sürecinde hata fırlatır.
import ExcelJS from "exceljs";
import { BusinessRuleError } from "../../lib/errors";
import type { Cell } from "./parsers";
import type { SourceRow } from "./plan";

const REQUIRED = {
  Cariler: ["Cari Kodu", "Ünvan", "Tipi", "VKN / TCKN", "Açılış Bakiyesi", "B/A"],
  Ürünler: ["Stok Kodu", "Ürün Adı", "Birim", "KDV", "Satış Fiyatı", "Merkez Depo", "OSB Depo"],
} as const;

// exceljs bir hücreyi düz değer, zengin metin ({richText}), formül ({result}),
// köprü ({text, hyperlink}) veya hata nesnesi olarak dönebilir; hepsini düz
// değere indiriyoruz.
function toCell(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date || typeof value !== "object") return value as Cell;
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  if ("result" in value) return toCell(value.result as ExcelJS.CellValue);
  if ("text" in value) return String(value.text);
  if ("error" in value) return null;
  return null;
}

function readSheet(workbook: ExcelJS.Workbook, name: keyof typeof REQUIRED): SourceRow[] {
  const sheet = workbook.getWorksheet(name);
  if (!sheet) {
    throw new BusinessRuleError(`Excel'de "${name}" sayfası bulunamadı.`, 400);
  }

  const headers: string[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col] = String(toCell(cell.value) ?? "").trim();
  });
  const missing = REQUIRED[name].filter((h) => !headers.includes(h));
  if (missing.length > 0) {
    throw new BusinessRuleError(`"${name}" sayfasında eksik sütun: ${missing.join(", ")}`, 400);
  }

  const rows: SourceRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const cells: Record<string, Cell> = {};
    let hasValue = false;
    headers.forEach((header, col) => {
      if (!header) return;
      const value = toCell(row.getCell(col).value);
      cells[header] = value;
      if (value !== null && value !== "") hasValue = true;
    });
    if (hasValue) rows.push({ rowNumber, cells });
  });
  return rows;
}

export async function readLegacyWorkbook(
  buffer: ArrayBuffer,
): Promise<{ parties: SourceRow[]; products: SourceRow[] }> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new BusinessRuleError("Dosya okunamadı; geçerli bir .xlsx dosyası yükleyin.", 400);
  }
  return {
    parties: readSheet(workbook, "Cariler"),
    products: readSheet(workbook, "Ürünler"),
  };
}
