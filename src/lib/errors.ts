// İş kuralı ihlalleri için ortak hata sınıfı (yetersiz stok, aynı depoya
// transfer, risk limiti vb.). Bunlar "sunucu hatası" değil, kullanıcının
// düzeltebileceği durumlardır; withApi bu sınıfı tanıyıp mesajı olduğu gibi
// ve uygun HTTP koduyla döner (500 yerine).
export class BusinessRuleError extends Error {
  readonly status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.name = "BusinessRuleError";
    this.status = status;
  }
}
