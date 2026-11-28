import { ModulePlaceholder } from "../module-placeholder";

export default function KullanicilarPage() {
  return (
    <ModulePlaceholder
      moduleCode="M01"
      title="Kullanıcılar"
      description="Kullanıcı ekleme/pasifleştirme ve rol atama ekranı burada görünecek. Auth/RBAC altyapısı zaten aktif (bkz. src/lib/auth)."
    />
  );
}
