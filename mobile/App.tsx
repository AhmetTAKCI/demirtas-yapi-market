// Demirtaş Saha: satışçının çevrimdışı çalışan sipariş uygulaması (Modül 08).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, BackHandler, FlatList, KeyboardAvoidingView, Pressable, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import NetInfo from "@react-native-community/netinfo";
import { ApiError, clearSession, downloadSnapshot, loadSession, loadSnapshot, login, queue, scopeOf, sendOrder, type Customer, type Session, type Snapshot } from "./src/api";
import type { QueuedOrder } from "./src/queue";
import { OrderScreen } from "./src/order-screen";
import { fold } from "./src/text";
import { Button, C, Card, Field, money, s } from "./src/ui";

const DEFAULT_URL = process.env.EXPO_PUBLIC_API_URL ?? "";
const STATUS: Record<string, string> = { PENDING_RISK_APPROVAL: "Patron onayı bekliyor", APPROVED: "Onaylı", PARTIALLY_SHIPPED: "Kısmi sevk", FULLY_SHIPPED: "Sevk edildi", REJECTED: "Reddedildi", CANCELLED: "İptal" };

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => { loadSession().then(setSession).catch(() => setSession(null)); }, []);
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          {session === undefined ? null : session === null ? <Login onDone={setSession} /> : <Home key={scopeOf(session)} session={session} onLogout={() => setSession(null)} />}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Login({ onDone }: { onDone: (s: Session) => void }) {
  const [url, setUrl] = useState(DEFAULT_URL);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      onDone(await login(url, email, password));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Sunucuya ulaşılamadı. İlk giriş için internet gerekir.");
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 12 }}>
      <Text style={s.h1}>Demirtaş Saha Satış</Text>
      <Text style={s.muted}>İlk giriş internet ister; sonrasında çevrimdışı çalışır.</Text>
      <Field label="Sunucu adresi" autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://..." value={url} onChangeText={setUrl} />
      <Field label="E-posta" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" value={email} onChangeText={setEmail} />
      <Field label="Parola" secureTextEntry autoCapitalize="none" value={password} onChangeText={setPassword} />
      {error && <Text style={{ color: C.red }}>{error}</Text>}
      <Button title="Giriş yap" busy={busy} disabled={!url || !email || !password} onPress={submit} />
    </View>
  );
}

function Home({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [orders, setOrders] = useState<QueuedOrder[]>([]);
  const [tab, setTab] = useState<"customers" | "orders">("customers");
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [online, setOnline] = useState<boolean | null>(null);
  const scope = scopeOf(session);
  const syncing = useRef(false);

  const refreshOrders = useCallback(() => queue.list(scope).then(setOrders), [scope]);

  // Eşitleme: önce bekleyen siparişler gider, sonra güncel bakiye/ürün iner.
  const sync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    setBusy(true);
    try {
      const result = await queue.sync(scope, (o) => sendOrder(session, o));
      await refreshOrders();
      if (result.authRequired) {
        setMessage("Oturum süresi doldu: çıkış yapıp tekrar girin. Bekleyen siparişler telefonda saklanıyor.");
        return;
      }
      setSnapshot(await downloadSnapshot(session));
      setMessage(result.rejected ? `${result.rejected} sipariş reddedildi, Siparişler sekmesine bakın.` : result.sent ? `${result.sent} sipariş gönderildi.` : "Güncel.");
    } catch (e) {
      setMessage(e instanceof ApiError && e.status === 401 ? "Oturum süresi doldu: çıkış yapıp tekrar girin." : "Çevrimdışı. Siparişler telefonda saklanıyor, bağlantı gelince gönderilecek.");
    } finally {
      syncing.current = false;
      setBusy(false);
    }
  }, [scope, session, refreshOrders]);

  useEffect(() => {
    loadSnapshot(session).then((saved) => saved && setSnapshot((current) => current ?? saved)).catch(() => undefined);
    refreshOrders().catch(() => undefined);
    // Bağlantı geldiğinde ve uygulama öne geldiğinde kendiliğinden eşitler.
    const net = NetInfo.addEventListener((state) => {
      const up = state.isConnected !== false && state.isInternetReachable !== false;
      setOnline(up);
      if (up) void sync();
    });
    const app = AppState.addEventListener("change", (state) => { if (state === "active") void sync(); });
    return () => { net(); app.remove(); };
  }, [session, sync, refreshOrders]);

  // Geçici hatada (sunucu meşgul, zayıf hat) bekleyen varken dakikada bir yeniden dener.
  const pendingCount = orders.filter((o) => o.state === "PENDING").length;
  useEffect(() => {
    if (!pendingCount) return;
    const timer = setInterval(() => void sync(), 60_000);
    return () => clearInterval(timer);
  }, [pendingCount, sync]);

  useEffect(() => {
    if (customer) return; // sipariş ekranı geri tuşunu kendisi yönetir
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { if (tab === "orders") { setTab("customers"); return true; } return false; });
    return () => sub.remove();
  }, [customer, tab]);

  const customers = useMemo(() => {
    const needle = fold(search);
    return (snapshot?.customers ?? []).filter((c) => fold(c.label).includes(needle));
  }, [snapshot, search]);

  if (customer && snapshot) {
    const fresh = snapshot.customers.find((c) => c.id === customer.id) ?? customer;
    return (
      <OrderScreen
        session={session}
        snapshot={snapshot}
        customer={fresh}
        orders={orders}
        onBack={() => setCustomer(null)}
        onSaved={() => { setCustomer(null); setTab("orders"); void refreshOrders().then(sync); }}
      />
    );
  }

  function logout() {
    Alert.alert("Çıkış", pendingCount ? `${pendingCount} gönderilmemiş sipariş var. Silinmez; aynı kullanıcıyla tekrar girince gönderilir.` : "Çıkış yapılsın mı?", [
      { text: "Vazgeç", style: "cancel" },
      { text: "Çıkış yap", onPress: () => void clearSession().then(onLogout) },
    ]);
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: 16, gap: 8 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <View>
            <Text style={s.h2}>{session.fullName}</Text>
            <Text style={[s.muted, { color: online === false ? C.red : C.muted }]}>{online === false ? "Çevrimdışı" : "Çevrimiçi"}{pendingCount ? ` · ${pendingCount} sipariş bekliyor` : ""}</Text>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title="Eşitle" tone="light" busy={busy} onPress={() => void sync()} />
            <Button title="Çıkış" tone="light" onPress={logout} />
          </View>
        </View>
        {message ? <Text style={s.muted}>{message}</Text> : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["customers", "orders"] as const).map((t) => (
            <View key={t} style={{ flex: 1 }}><Button title={t === "customers" ? "Müşteriler" : "Siparişler"} tone={tab === t ? "dark" : "light"} onPress={() => setTab(t)} /></View>
          ))}
        </View>
        {tab === "customers" && <Field label="Müşteri ara" value={search} onChangeText={setSearch} />}
      </View>

      {tab === "customers" ? (
        <FlatList
          data={customers}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 8 }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={s.muted}>{snapshot ? "Müşteri bulunamadı." : "Veri indirilmedi. İnternete bağlanıp Eşitle'ye basın."}</Text>}
          renderItem={({ item }) => {
            const over = item.limit !== null && Number(item.exposure) > Number(item.limit);
            return (
              <Pressable onPress={() => setCustomer(item)}>
                <Card tone={item.blocked ? "red" : over ? "amber" : undefined}>
                  <Text style={{ color: C.ink, fontWeight: "600" }}>{item.label}</Text>
                  <Text style={s.muted}>Bakiye {money(item.balance)} · {item.limit === null ? "limit tanımsız" : `limit ${money(item.limit)}`}{item.mine ? " · benim müşterim" : ""}</Text>
                  {item.blocked ? <Text style={{ color: C.red }}>Sipariş blokesi</Text> : over ? <Text style={{ color: C.amber }}>Risk limiti aşılmış</Text> : null}
                </Card>
              </Pressable>
            );
          }}
        />
      ) : (
        <FlatList
          data={[...orders].reverse()}
          keyExtractor={(o) => o.key}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 8 }}
          ListHeaderComponent={<Text style={s.muted}>Bu telefondan girilenler</Text>}
          ListEmptyComponent={<Text style={s.muted}>Henüz yok.</Text>}
          renderItem={({ item }) => (
            <Card tone={item.state === "FAILED" ? "red" : item.state === "PENDING" ? "amber" : undefined}>
              <Text style={{ color: C.ink, fontWeight: "600" }}>{item.partyName}</Text>
              <Text style={s.muted}>{new Date(item.createdAt).toLocaleString("tr-TR")} · {money(item.total)}</Text>
              <Text style={{ color: item.state === "FAILED" ? C.red : item.state === "PENDING" ? C.amber : C.green }}>
                {item.state === "PENDING" ? "Gönderilmeyi bekliyor" : item.state === "FAILED" ? `Reddedildi: ${item.error}` : `${item.number} · ${STATUS[item.serverStatus ?? ""] ?? "Gönderildi"}`}
              </Text>
              {item.state === "FAILED" && <Button title="Listeden kaldır" tone="light" onPress={() => void queue.dismiss(item.key).then(refreshOrders)} />}
            </Card>
          )}
          ListFooterComponent={
            <View style={{ gap: 8, marginTop: 12 }}>
              <Text style={s.muted}>Sunucudaki son siparişlerim</Text>
              {(snapshot?.orders ?? []).map((o) => (
                <Card key={o.id}>
                  <Text style={{ color: C.ink, fontWeight: "600" }}>{o.number} · {o.partyName}</Text>
                  <Text style={s.muted}>{money(o.total)} · {STATUS[o.status] ?? o.status}</Text>
                </Card>
              ))}
            </View>
          }
        />
      )}
    </View>
  );
}
