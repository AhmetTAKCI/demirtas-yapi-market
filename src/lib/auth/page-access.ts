// Sayfa erişim haritası: proxy.ts (yönlendirme), menü ve sayfaların kendi
// kontrolü (requirePage) aynı haritayı kullanır; kurallar birbirinden ayrışamaz.
import { Role } from "@/generated/prisma/enums";

export const PAGE_ACCESS: Record<string, Role[]> = {
  "/panel": [Role.PATRON],
  "/cari": [Role.PATRON, Role.MUHASEBE],
  "/stok": [Role.PATRON, Role.MUHASEBE, Role.DEPO],
  "/asistan": [Role.PATRON],
  "/siparisler": [Role.PATRON, Role.MUHASEBE, Role.DEPO, Role.SATISCI],
  "/faturalar": [Role.PATRON, Role.MUHASEBE],
  "/cekler": [Role.PATRON, Role.MUHASEBE],
  "/kullanicilar": [Role.PATRON],
  "/islem-kaydi": [Role.PATRON],
  "/aktarim": [Role.PATRON, Role.MUHASEBE],
};
