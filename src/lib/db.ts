// Tüm uygulamanın paylaştığı tek Prisma Client örneği.
//
// Prisma 7'de şema dosyası artık bağlantı dizesini içermiyor (bkz.
// prisma/schema.prisma yorumları); PrismaClient'a bir "driver adapter"
// (burada @prisma/adapter-pg) vermemiz gerekiyor. Next.js geliştirme
// modunda dosyalar sık sık yeniden yüklendiği için PrismaClient'ı global
// nesneye asıp tekrar kullanıyoruz; aksi halde her yeniden yüklemede yeni
// bir bağlantı havuzu açılır ve "too many connections" hatası alınır.
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({ adapter });
}

export const db = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
