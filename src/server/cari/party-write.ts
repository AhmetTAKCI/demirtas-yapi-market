// Cari kartı ekleme ve güncelleme — iş kuralları ve yetki ayrıntıları burada.
import "server-only";
import Decimal from "decimal.js";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { writeAuditLog } from "@/lib/audit";
import type { SessionPayload } from "@/lib/auth/session";
import { nextPartyCode } from "./cari-service";
import type { PartyInput } from "./party-schema";

async function assertSalesperson(salespersonId: string | null) {
  if (!salespersonId) return;
  const user = await db.user.findUnique({ where: { id: salespersonId } });
  if (!user || user.role !== "SATISCI" || !user.isActive) {
    throw new BusinessRuleError("Seçilen kullanıcı aktif bir satışçı değil.", 400);
  }
}

function toData(input: PartyInput) {
  return {
    name: input.name,
    type: input.type,
    currency: input.currency,
    taxId: input.taxId,
    taxOffice: input.taxOffice,
    phone: input.phone,
    email: input.email,
    city: input.city,
    district: input.district,
    note: input.note,
    riskLimit: input.riskLimit?.toString() ?? null,
    isOrderBlocked: input.isOrderBlocked,
    isActive: input.isActive,
    salespersonId: input.salespersonId,
  };
}

export async function createParty(input: PartyInput, session: SessionPayload) {
  // Risk limiti ve bloke patronun kararıdır; muhasebe yeni cariyi bunlarsız açar
  // (limit tanımsız, bloke yok), patron sonra belirler.
  if (session.role !== "PATRON" && (input.riskLimit !== null || input.isOrderBlocked)) {
    throw new BusinessRuleError("Risk limiti ve sipariş blokesini yalnızca patron belirleyebilir.", 403);
  }
  await assertSalesperson(input.salespersonId);

  const code = input.code || (await nextPartyCode(input.type));
  if (input.taxId) {
    const same = await db.party.findFirst({ where: { taxId: input.taxId } });
    if (same) throw new BusinessRuleError(`Bu VKN/TCKN zaten kayıtlı: ${same.code} ${same.name}`, 409);
  }

  const party = await db.party.create({ data: { code, ...toData(input) } });
  await writeAuditLog({ userId: session.userId, action: "PARTY_CREATE", entityType: "Party", entityId: party.id, after: party });
  return party;
}

export async function updateParty(id: string, input: PartyInput, session: SessionPayload) {
  const before = await db.party.findUnique({ where: { id } });
  if (!before) throw new BusinessRuleError("Cari bulunamadı.", 404);

  // Yetki ayrıntısı SUNUCUDA: muhasebe iletişim bilgilerini güncelleyebilir,
  // ama risk limiti ve sipariş blokesi yalnızca patronun kararıdır.
  // "25000.00" (veritabanı) ile "25000" (form) aynı limit sayılmalı.
  const normalize = (v: { toString(): string } | null) => (v === null ? null : new Decimal(v.toString()).toString());
  const riskChanged = normalize(before.riskLimit) !== normalize(input.riskLimit);
  const blockChanged = before.isOrderBlocked !== input.isOrderBlocked;
  if (session.role !== "PATRON" && (riskChanged || blockChanged)) {
    throw new BusinessRuleError("Risk limiti ve sipariş blokesini yalnızca patron değiştirebilir.", 403);
  }

  // Hareketi olan carinin para birimi değiştirilemez: mevcut tutarların
  // anlamı (EUR mu TL mi) bir anda değişir ve geçmiş bozulur.
  if (before.currency !== input.currency) {
    const hasMovements = await db.partyTransaction.count({ where: { partyId: id } });
    if (hasMovements > 0) {
      throw new BusinessRuleError("Hareketi olan carinin para birimi değiştirilemez.", 409);
    }
  }
  if (input.code && input.code !== before.code) {
    throw new BusinessRuleError("Cari kodu değiştirilemez (geçmiş belgeler bu koda bağlı).", 409);
  }
  if (input.taxId && input.taxId !== before.taxId) {
    const same = await db.party.findFirst({ where: { taxId: input.taxId, id: { not: id } } });
    if (same) throw new BusinessRuleError(`Bu VKN/TCKN başka bir caride kayıtlı: ${same.code} ${same.name}`, 409);
  }
  await assertSalesperson(input.salespersonId);

  const after = await db.party.update({ where: { id }, data: toData(input) });
  await writeAuditLog({ userId: session.userId, action: "PARTY_UPDATE", entityType: "Party", entityId: id, before, after });
  return after;
}
