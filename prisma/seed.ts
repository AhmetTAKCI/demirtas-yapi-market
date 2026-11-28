// Teslim listesindeki "her rol için bir deneme kullanıcısı" şartını
// karşılayan tohum (seed) betiği. `npx prisma db seed` ile (veya
// `migrate dev` sonrası otomatik) çalışır.
//
// NOT: Bu dosya PrismaClient'ı doğrudan kendi bağlantısıyla kurar
// (src/lib/db.ts'teki Next.js'e özgü global-cache mantığına ihtiyacı yok;
// bu script tek seferlik ve kısa ömürlü bir Node process'idir).
// Next.js .env'i kendisi yükler ama bu betik düz bir Node süreci olarak
// çalışıyor; dotenv olmadan DATABASE_URL boş kalır ve bağlantı kurulamaz.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Role } from "../src/generated/prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { normalizeEmail } from "../src/lib/auth/email";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const db = new PrismaClient({ adapter });

// Demo parolası tüm deneme kullanıcıları için ortaktır ve sadece
// değerlendirme ortamında kullanılacağı için README'de açıkça yazılır;
// gerçek bir müşteri ortamında ilk girişte parola değiştirme zorunlu
// tutulurdu (bkz. README "Bilinen sınırlamalar").
const DEMO_PASSWORD = "Demo1234!";

const DEMO_USERS: Array<{ email: string; fullName: string; role: Role }> = [
  { email: "patron@demirtas.local", fullName: "Ahmet Demirtaş (Patron)", role: Role.PATRON },
  { email: "muhasebe@demirtas.local", fullName: "Fatma Yılmaz (Muhasebe)", role: Role.MUHASEBE },
  { email: "depo@demirtas.local", fullName: "Hasan Kaya (Depo)", role: Role.DEPO },
  { email: "satisci@demirtas.local", fullName: "Mehmet Çelik (Satışçı)", role: Role.SATISCI },
];

const WAREHOUSES = [
  { code: "MERKEZ", name: "Merkez Depo" },
  { code: "OSB", name: "Organize Sanayi Depo" },
];

async function main() {
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  for (const user of DEMO_USERS) {
    // Girişte kullanılan normalleştirmenin aynısı: kayıt ve arama aynı biçimde olmalı.
    const email = normalizeEmail(user.email);
    await db.user.upsert({
      where: { email },
      update: {}, // Zaten varsa dokunma — seed script'i tekrar çalıştırmak güvenli.
      create: { ...user, email, passwordHash },
    });
  }

  for (const warehouse of WAREHOUSES) {
    await db.warehouse.upsert({
      where: { code: warehouse.code },
      update: {},
      create: warehouse,
    });
  }

  console.log("Tohumlama tamamlandı. Deneme kullanıcıları:");
  for (const user of DEMO_USERS) {
    console.log(`  ${user.email} / ${DEMO_PASSWORD}  (${user.role})`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
