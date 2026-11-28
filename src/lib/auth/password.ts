// Parola hashleme/doğrulama yardımcıları.
//
// bcrypt, her hash için farklı bir "salt" ürettiğinden aynı parolayı giren
// iki kullanıcının veritabanındaki hash değerleri birbirinden farklı olur;
// bu da "rainbow table" saldırılarını anlamsız kılar. cost=12, günümüz
// donanımında brute-force'u yavaşlatacak kadar yüksek, isteği yavaşlatacak
// kadar düşük bir dengedir (OWASP önerisiyle uyumlu).
import bcrypt from "bcryptjs";

const BCRYPT_COST = 12;

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, BCRYPT_COST);
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string,
): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}
