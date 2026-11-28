// E-posta adresini karşılaştırmadan önce tek bir biçime getirir.
//
// Sorun: kullanıcı "Patron@demirtas.local" yazınca (telefon klavyesi ilk harfi
// otomatik büyütür) veritabanındaki "patron@demirtas.local" ile eşleşmiyor ve
// doğru parolaya rağmen "hatalı" uyarısı alıyordu.
//
// Türkçe'ye özgü tuzak: "İ".toLowerCase() sonucu düz "i" DEĞİL, "i" + birleşik
// nokta (U+0307) olur. NFKD ayrıştırıp birleşik işaretleri atarak bunu düz
// "i"ye çeviriyoruz; noktasız "ı" da "i" yapılır (e-posta adresleri ASCII'dir).
export function normalizeEmail(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i");
}
