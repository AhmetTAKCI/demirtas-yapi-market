// Müşteri kartı (bakiye, risk) ve sipariş girişi. Tamamen çevrimdışı çalışır.
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, BackHandler, FlatList, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Crypto from "expo-crypto";
import Decimal from "decimal.js";
import { calculateInvoiceLine, calculateInvoiceTotals } from "./invoice-calc";
import { queue, scopeOf, type Customer, type Product, type Session, type Snapshot } from "./api";
import { ordersNotInSnapshot, type QueuedOrder } from "./queue";
import { fold } from "./text";
import { Button, C, Card, Field, Line, money, s } from "./ui";

type Draft = { key: number; product: Product; quantity: string; unitPrice: string; discount: string };
const UNITS: Record<string, string> = { KG: "kg", TORBA: "torba", TON: "ton", ADET: "adet", METRE: "m", M2: "m²", KOVA: "kova", KUTU: "kutu", PAKET: "paket", RULO: "rulo", BOY: "boy", MAKARA: "makara" };

// "12,5" -> 12.5; geçersizse null (sessizce 0 sayılmaz).
function parse(value: string): Decimal | null {
  const text = value.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  return new Decimal(text);
}

export function OrderScreen({ session, snapshot, customer, orders, onBack, onSaved }: {
  session: Session; snapshot: Snapshot; customer: Customer; orders: QueuedOrder[]; onBack: () => void; onSaved: () => void;
}) {
  // Anahtar bu ekran açılışında bir kez üretilir: "Kaydet"e iki kez basmak tek sipariş üretir.
  const [key] = useState(() => Crypto.randomUUID());
  const saving = useRef(false);
  const counter = useRef(0);
  const [lines, setLines] = useState<Draft[]>([]);
  const [general, setGeneral] = useState("0");
  const [term, setTerm] = useState("30");
  const [note, setNote] = useState("");
  const [picker, setPicker] = useState(false);
  const [search, setSearch] = useState("");

  const local = ordersNotInSnapshot(orders, customer.id, snapshot.syncedAt).reduce((t, o) => t.plus(o.total), new Decimal(0));
  const exposure = new Decimal(customer.exposure).plus(local);

  const calc = useMemo(() => {
    const g = parse(general);
    if (!g || g.gt(100)) return { error: "Genel iskonto 0-100 arası olmalı.", totals: null };
    if (!/^[0-9]+$/.test(term) || Number(term) > 365) return { error: "Vade 0-365 gün arası olmalı.", totals: null };
    const results = [];
    for (const l of lines) {
      const q = parse(l.quantity), p = parse(l.unitPrice), d = parse(l.discount);
      if (!q || q.lte(0)) return { error: `${l.product.name}: miktar girin.`, totals: null };
      if (!p || p.lte(0)) return { error: `${l.product.name}: birim fiyat girin.`, totals: null };
      if (!d || d.gt(100)) return { error: `${l.product.name}: iskonto 0-100 arası olmalı.`, totals: null };
      results.push(calculateInvoiceLine({ quantity: q, unitPrice: p, lineDiscountPercent: d, vatRate: l.product.vatRate }, g));
    }
    return { error: lines.length ? null : "Ürün ekleyin.", totals: calculateInvoiceTotals(results) };
  }, [lines, general, term]);

  const total = calc.totals?.grandTotal ?? new Decimal(0);
  const after = exposure.plus(total);
  const overLimit = customer.limit !== null && after.gt(customer.limit);

  const found = useMemo(() => {
    const needle = fold(search);
    return snapshot.products.filter((p) => fold(`${p.code} ${p.name}`).includes(needle)).slice(0, 60);
  }, [search, snapshot.products]);

  const setLine = (k: number, patch: Partial<Draft>) => setLines((all) => all.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  async function save() {
    if (saving.current || calc.error || !calc.totals) return;
    saving.current = true;
    try {
      await queue.add({
        key,
        scope: scopeOf(session),
        createdAt: new Date().toISOString(),
        partyId: customer.id,
        partyName: customer.label,
        total: total.toFixed(2),
        body: {
          partyId: customer.id,
          idempotencyKey: key,
          generalDiscountPercent: parse(general)!.toString(),
          paymentTermDays: Number(term),
          note: note.trim() || undefined,
          // Fiyat siparişle birlikte gider: satışçının müşteriye söylediği fiyat,
          // sipariş günler sonra eşitlense de değişmez.
          items: lines.map((l) => ({ productId: l.product.id, quantity: parse(l.quantity)!.toString(), unitPrice: parse(l.unitPrice)!.toString(), lineDiscountPercent: parse(l.discount)!.toString() })),
        },
      });
      onSaved();
    } catch {
      saving.current = false;
      Alert.alert("Kaydedilemedi", "Sipariş telefona yazılamadı. Boş alan olup olmadığını kontrol edip tekrar deneyin.");
    }
  }

  function back() {
    if (lines.length === 0) return onBack();
    Alert.alert("Sipariş kaydedilmedi", "Girilen satırlar silinsin mi?", [{ text: "Devam et", style: "cancel" }, { text: "Sil ve çık", style: "destructive", onPress: onBack }]);
  }

  // Android geri tuşu da ekrandaki "‹" gibi davranır: dolu formu sormadan silmez.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { back(); return true; });
    return () => sub.remove();
  });

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Pressable onPress={back} hitSlop={12}><Text style={s.muted}>‹ Müşteriler</Text></Pressable>
      <Text style={s.h1}>{customer.label}</Text>
      <Card tone={customer.blocked ? "red" : undefined}>
        {customer.blocked && <Text style={{ color: C.red, fontWeight: "700" }}>Sipariş blokesi: {customer.note ?? "mal verilmiyor"}</Text>}
        <Line label="Bakiye" value={`${money(Math.abs(Number(customer.balance)))} ${Number(customer.balance) >= 0 ? "(B)" : "(A)"}`} strong />
        <Line label="Risk limiti" value={customer.limit === null ? "tanımsız" : money(customer.limit)} />
        <Line label="Riskteki tutar" value={money(exposure.toString())} />
        {local.gt(0) && <Line label="  bunun telefondaki siparişi" value={money(local.toString())} />}
        {!customer.blocked && customer.note && <Text style={s.muted}>Not: {customer.note}</Text>}
        <Text style={s.muted}>Veri: {new Date(snapshot.syncedAt).toLocaleString("tr-TR")}</Text>
      </Card>

      {!customer.blocked && (
        <>
          {lines.map((l) => (
            <Card key={l.key}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={[s.h2, { flex: 1 }]}>{l.product.name}</Text>
                <Pressable accessibilityLabel="Satırı sil" hitSlop={12} onPress={() => setLines((all) => all.filter((x) => x.key !== l.key))}><Text style={{ color: C.red }}>Sil</Text></Pressable>
              </View>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Field label={`Miktar (${UNITS[l.product.salesUnit] ?? l.product.salesUnit})`} keyboardType="decimal-pad" value={l.quantity} onChangeText={(v) => setLine(l.key, { quantity: v })} style={{}} />
                <Field label="Birim fiyat" keyboardType="decimal-pad" value={l.unitPrice} onChangeText={(v) => setLine(l.key, { unitPrice: v })} style={{}} />
                <Field label="İskonto %" keyboardType="decimal-pad" value={l.discount} onChangeText={(v) => setLine(l.key, { discount: v })} style={{}} />
              </View>
              <Text style={s.muted}>KDV %{l.product.vatRate} · fiyat KDV hariç</Text>
            </Card>
          ))}
          <Button title="+ Ürün ekle" tone="light" onPress={() => { setSearch(""); setPicker(true); }} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Field label="Genel iskonto %" keyboardType="decimal-pad" value={general} onChangeText={setGeneral} style={{}} />
            <Field label="Vade (gün)" keyboardType="number-pad" value={term} onChangeText={(v) => setTerm(v.replace(/\D/g, ""))} style={{}} />
          </View>
          <Field label="Not" value={note} onChangeText={setNote} maxLength={500} />
          {calc.totals && lines.length > 0 && (
            <Card tone={overLimit ? "amber" : undefined}>
              <Line label="İskonto" value={money(calc.totals.totalDiscount.toString())} />
              <Line label="KDV" value={money(calc.totals.totalVat.toString())} />
              <Line label="Genel toplam" value={money(total.toString())} strong />
              {overLimit && <Text style={{ color: C.amber }}>Limit aşılıyor ({money(after.toString())}). Sipariş patron onayına düşer.</Text>}
            </Card>
          )}
          {calc.error && lines.length > 0 && <Text style={{ color: C.red }}>{calc.error}</Text>}
          <Button title="Siparişi kaydet" disabled={Boolean(calc.error)} onPress={save} />
        </>
      )}

      <Modal visible={picker} animationType="slide" onRequestClose={() => setPicker(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: 16, gap: 10 }}>
          <Field label="Ürün ara (kod veya ad)" autoFocus value={search} onChangeText={setSearch} />
          <FlatList
            data={found}
            keyExtractor={(p) => p.id}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable
                style={{ paddingVertical: 12, borderBottomWidth: 1, borderColor: C.line }}
                onPress={() => {
                  setLines((all) => [...all, { key: ++counter.current, product: item, quantity: "", unitPrice: Number(item.listPrice) > 0 ? new Decimal(item.listPrice).toString().replace(".", ",") : "", discount: "0" }]);
                  setPicker(false);
                }}
              >
                <Text style={{ color: C.ink }}>{item.name}</Text>
                <Text style={s.muted}>{item.code} · {money(item.listPrice)} / {UNITS[item.salesUnit] ?? item.salesUnit}</Text>
              </Pressable>
            )}
          />
          <Button title="Vazgeç" tone="light" onPress={() => setPicker(false)} />
        </SafeAreaView>
      </Modal>
    </ScrollView>
  );
}
