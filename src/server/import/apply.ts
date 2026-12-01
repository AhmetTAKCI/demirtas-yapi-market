// ESKİ VERİ AKTARIMI — PLANIN VERİTABANINA YAZILMASI (Modül 06).
//
// Tüm yazma işlemleri TEK BİR veritabanı işleminde (transaction) yapılır:
// ortada bir hata olursa hiçbir şey yazılmaz; "yarısı aktarılmış" bir
// veritabanı oluşamaz.
//
// Tekrar çalıştırılabilirlik (brif: "ikinci çalıştırmada kayıtlar çoğalmamalı"):
//  - Cari ve ürünler koda göre UPSERT edilir (varsa güncellenir, yoksa oluşur).
//  - Açılış bakiyesi cari başına TEK bir OPENING_BALANCE hareketidir; varsa
//    güncellenir, eklenmez.
//  - Açılış stoğu ürün başına OPENING tipli hareketlerdir; yeniden yazılır.
//  - Değişmemiş satırlar plan aşamasında atlanır (SKIPPED_DUPLICATE).
//
// "server-only" içe aktarılmaz (bkz. reader.ts notu); PrismaClient dışarıdan verilir.
import Decimal from "decimal.js";
import type { PrismaClient } from "../../generated/prisma/client";
import { BusinessRuleError } from "../../lib/errors";
import {
  emptyExistingState,
  OPENING_BALANCE_DATE,
  planParties,
  planProducts,
  type ExistingState,
  type PlannedRow,
} from "./plan";
import { companyKey, fold } from "./parsers";
import { readLegacyWorkbook } from "./reader";

// Açılış stoğu hareketlerinin tarihi: bakiyelerle aynı gün, gün sonu. Böylece
// stok ekranında "31.12.2025 günü sonundaki stok" tam olarak Excel'i gösterir.
const OPENING_STOCK_AT = new Date(Date.UTC(2025, 11, 31, 20, 59, 59)); // 23:59:59 TSİ

export async function loadExistingState(db: PrismaClient): Promise<ExistingState> {
  const state = emptyExistingState();
  const [rows, parties, products] = await Promise.all([
    db.importRow.findMany({
      where: { status: { in: ["IMPORTED", "CORRECTED", "WARNING"] } },
      select: { sourceRowHash: true },
      distinct: ["sourceRowHash"],
    }),
    db.party.findMany({ select: { code: true, name: true, taxId: true } }),
    db.product.findMany({ select: { code: true, name: true } }),
  ]);
  rows.forEach((r) => state.importedHashes.add(r.sourceRowHash));
  for (const p of parties) {
    state.partyCodes.add(p.code);
    if (p.taxId) state.partyCodeByTaxId.set(p.taxId, p.code);
    state.partyCodeByCompanyKey.set(companyKey(p.name), p.code);
  }
  for (const p of products) {
    state.productCodes.add(p.code);
    state.productCodeByNameKey.set(fold(p.name), p.code);
  }
  return state;
}

export type ImportSummary = {
  batchId: string;
  total: number;
  imported: number;
  corrected: number;
  warning: number;
  failed: number;
  skipped: number;
};

function count(rows: PlannedRow<unknown>[], status: PlannedRow<unknown>["status"]) {
  return rows.filter((r) => r.status === status).length;
}

export async function runLegacyImport(
  db: PrismaClient,
  input: { buffer: ArrayBuffer; fileName: string; userId: string },
): Promise<ImportSummary> {
  const { parties, products } = await readLegacyWorkbook(input.buffer);
  const existing = await loadExistingState(db);
  const partyPlan = planParties(parties, existing);
  const productPlan = planProducts(products, existing);
  const all = [...partyPlan, ...productPlan] as PlannedRow<unknown>[];

  const summary = await db.$transaction(
    async (tx) => {
      const warehouses = await tx.warehouse.findMany({ where: { code: { in: ["MERKEZ", "OSB"] } } });
      const warehouseId = Object.fromEntries(warehouses.map((w) => [w.code, w.id]));
      if (!warehouseId.MERKEZ || !warehouseId.OSB) {
        throw new BusinessRuleError("MERKEZ ve OSB depoları tanımlı değil (önce seed çalıştırılmalı).", 400);
      }
      const salespeople = await tx.user.findMany({ where: { role: "SATISCI" }, select: { id: true, email: true } });
      const salespersonId = new Map(salespeople.map((u) => [u.email, u.id]));

      const batch = await tx.importBatch.create({
        data: { sourceFile: input.fileName, startedById: input.userId },
      });

      const rowLinks = new Map<PlannedRow<unknown>, { partyId?: string; productId?: string }>();

      // --- Cariler ------------------------------------------------------------
      for (const row of partyPlan) {
        if (!row.data) continue;
        const d = row.data;
        const signedOpening = d.opening
          ? new Decimal(d.opening.amount).mul(d.opening.direction === "DEBIT" ? 1 : -1).toString()
          : "0";
        const fields = {
          name: d.name,
          type: d.type,
          currency: d.currency,
          taxId: d.taxId,
          taxOffice: d.taxOffice,
          phone: d.phone,
          email: d.email,
          city: d.city,
          district: d.district,
          note: d.note,
          riskLimit: d.riskLimit,
          isOrderBlocked: d.isOrderBlocked,
          isActive: d.isActive,
          salespersonId: d.salespersonEmail ? (salespersonId.get(d.salespersonEmail) ?? null) : null,
          // İşaretli (borç +, alacak −) açılış bakiyesi; asıl kaynak aşağıdaki cari harekettir.
          openingBalance: signedOpening,
        };
        const party = await tx.party.upsert({
          where: { code: d.code },
          update: fields,
          create: { code: d.code, ...fields },
        });

        const existingOpening = await tx.partyTransaction.findFirst({
          where: { partyId: party.id, kind: "OPENING_BALANCE" },
        });
        if (d.opening) {
          const tr = {
            direction: d.opening.direction,
            amount: d.opening.amount,
            dueDate: d.opening.dueDate,
            transactionDate: OPENING_BALANCE_DATE,
          };
          if (existingOpening) {
            await tx.partyTransaction.update({ where: { id: existingOpening.id }, data: tr });
          } else {
            await tx.partyTransaction.create({ data: { ...tr, partyId: party.id, kind: "OPENING_BALANCE" } });
          }
        } else if (existingOpening) {
          await tx.partyTransaction.delete({ where: { id: existingOpening.id } });
        }
        rowLinks.set(row as PlannedRow<unknown>, { partyId: party.id });
      }

      // --- Ürünler ------------------------------------------------------------
      for (const row of productPlan) {
        if (!row.data) continue;
        const d = row.data;
        const fields = {
          name: d.name,
          category: d.category,
          barcode: d.barcode,
          vatRate: d.vatRate,
          baseUnit: d.baseUnit,
          salesUnit: d.salesUnit,
          unitsPerSalesUnit: d.unitsPerSalesUnit,
          purchaseUnit: d.purchaseUnit,
          unitsPerPurchaseUnit: d.unitsPerPurchaseUnit,
          criticalStockLevel: d.criticalStockLevel,
          listPrice: d.listPrice,
          costPrice: d.costPrice,
        };
        const product = await tx.product.upsert({
          where: { code: d.code },
          update: fields,
          create: { code: d.code, ...fields },
        });

        await tx.stockMovement.deleteMany({ where: { productId: product.id, type: "OPENING" } });
        for (const [code, quantity] of Object.entries(d.openingStock)) {
          if (new Decimal(quantity).isZero()) continue;
          await tx.stockMovement.create({
            data: {
              productId: product.id,
              type: "OPENING",
              quantity,
              targetWarehouseId: warehouseId[code],
              referenceType: "LEGACY_IMPORT",
              referenceId: batch.id,
              createdById: input.userId,
              createdAt: OPENING_STOCK_AT,
            },
          });
        }
        rowLinks.set(row as PlannedRow<unknown>, { productId: product.id });
      }

      // --- Rapor satırları ----------------------------------------------------
      await tx.importRow.createMany({
        data: all.map((row) => ({
          batchId: batch.id,
          sheetName: row.sheet,
          rowNumber: row.rowNumber,
          sourceLabel: row.label,
          sourceRowHash: row.hash,
          status: row.status,
          reasons: row.reasons,
          ...rowLinks.get(row),
        })),
      });

      const result: ImportSummary = {
        batchId: batch.id,
        total: all.length,
        imported: count(all, "IMPORTED"),
        corrected: count(all, "CORRECTED"),
        warning: count(all, "WARNING"),
        failed: count(all, "FAILED"),
        skipped: count(all, "SKIPPED_DUPLICATE"),
      };
      await tx.importBatch.update({
        where: { id: batch.id },
        data: {
          finishedAt: new Date(),
          totalRows: result.total,
          importedRows: result.imported,
          correctedRows: result.corrected,
          warningRows: result.warning,
          failedRows: result.failed,
          skippedRows: result.skipped,
        },
      });
      return result;
    },
    // ~800 satır tek işlemde yazılıyor; Prisma'nın 5 sn'lik varsayılanı yetmez.
    { timeout: 280_000, maxWait: 10_000 },
  );

  await db.auditLog.create({
    data: {
      userId: input.userId,
      action: "LEGACY_IMPORT",
      entityType: "ImportBatch",
      entityId: summary.batchId,
      afterJson: summary,
    },
  });

  return summary;
}
