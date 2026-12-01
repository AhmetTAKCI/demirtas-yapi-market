// Tüm uygulamanın paylaştığı tek Prisma Client örneği.
//
// Prisma 7'de şema dosyası artık bağlantı dizesini içermiyor (bkz.
// prisma/schema.prisma yorumları); PrismaClient'a bir "driver adapter"
// (burada @prisma/adapter-pg) vermemiz gerekiyor. Next.js geliştirme
// modunda dosyalar sık sık yeniden yüklendiği için PrismaClient'ı global
// nesneye asıp tekrar kullanıyoruz; aksi halde her yeniden yüklemede yeni
// bir bağlantı havuzu açılır ve "too many connections" hatası alınır.
import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  readOnlyScope: AsyncLocalStorage<Prisma.TransactionClient> | undefined;
};

function createPrismaClient() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({ adapter });
}

const client = globalForPrisma.prisma ?? createPrismaClient();
const readOnlyScope = globalForPrisma.readOnlyScope ?? new AsyncLocalStorage<Prisma.TransactionClient>();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = client;
  globalForPrisma.readOnlyScope = readOnlyScope;
}

// `db` normalde doğrudan client'tır. runReadOnly() içindeyken aynı isimle açık olan
// SALT OKUNUR işlemi verir; mevcut servis fonksiyonları hiç değişmeden korunur.
export const db: PrismaClient = new Proxy(client, {
  get(target, property) {
    const tx = readOnlyScope.getStore();
    // Kapsamdayken yeni işlem açmak salt-okunur bağlantının dışına çıkmak olurdu.
    if (tx && typeof property === "string" && property.startsWith("$") && property !== "$queryRaw") {
      throw new Error(`Salt okunur kapsamda kullanılamaz: ${property}`);
    }
    const source = (tx ?? target) as unknown as Record<PropertyKey, unknown>;
    const value = source[property];
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(source) : value;
  },
});

/**
 * Verilen işi PostgreSQL'in READ ONLY işleminde çalıştırır (Modül 09, yapay zekâ
 * asistanı). Yazma girişimini uygulama kodu değil VERİTABANI reddeder (hata 25006):
 * koda yanlışlıkla yazan bir araç eklense bile kayıt değişemez.
 */
export function runReadOnly<T>(work: () => Promise<T>): Promise<T> {
  return client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return readOnlyScope.run(tx, work);
    },
    { timeout: 20_000, maxWait: 10_000 },
  );
}
