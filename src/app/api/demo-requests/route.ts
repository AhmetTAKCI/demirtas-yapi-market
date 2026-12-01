// Tanıtım sitesinin demo talep formu (Bölüm B). Herkese açıktır: oturum ve çerez
// kullanmadığı için withApi/CSRF gerekmez. Site, bu uca Vercel yönlendirmesiyle ulaşır.
import { z } from "zod";
import { db } from "@/lib/db";

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const schema = z.object({
  fullName: z.string().trim().min(3, "Adınızı yazın.").max(100),
  company: z.string().trim().min(2, "Firma adını yazın.").max(150),
  // Telefon tek biçimde saklanır: mükerrer talep biçim farkıyla kaçmasın.
  phone: z.string().transform((v) => v.replace(/\D/g, "").replace(/^(90|0)/, "")).pipe(z.string().regex(/^\d{10}$/, "Telefonu 05xx xxx xx xx biçiminde yazın.")),
  email: z.union([z.literal(""), z.email("E-posta geçersiz.").max(150)]).optional().transform((v) => v || null),
  city: z.string().trim().min(2, "İl seçin.").max(40),
  note: optional(500),
  source: optional(200),
  consent: z.literal(true, "Aydınlatma metnini onaylayın."),
  website: z.string().max(200).optional(), // insanların görmediği bal küpü alanı
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Form geçersiz." }, { status: 400 });
  const { website, consent, ...data } = parsed.data;
  void consent;
  if (website) return Response.json({ ok: true }, { status: 201 }); // bot: kaydetmeden başarılı görün

  const [recent, hourly] = await Promise.all([
    db.demoRequest.count({ where: { phone: data.phone, createdAt: { gte: new Date(Date.now() - 86_400_000) } } }),
    db.demoRequest.count({ where: { createdAt: { gte: new Date(Date.now() - 3_600_000) } } }),
  ]);
  if (recent > 0) return Response.json({ ok: true, duplicate: true }); // aynı kişi: ikinci kayıt ve dönüşüm yok
  if (hourly >= 60) return Response.json({ error: "Çok fazla talep alındı, lütfen telefonla ulaşın." }, { status: 429 });
  await db.demoRequest.create({ data: { ...data, consentAt: new Date() } });
  return Response.json({ ok: true }, { status: 201 });
}
