// Sunucu ve telefon belleği erişimi.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { interpretResponse, OrderQueue, type QueuedOrder, type SendResult } from "./queue";

export type Session = { baseUrl: string; token: string; userId: string; fullName: string };
export type Customer = {
  id: string; label: string; mine: boolean; balance: string; limit: string | null;
  exposure: string; blocked: boolean; note: string | null;
};
export type Product = { id: string; code: string; name: string; salesUnit: string; listPrice: string; vatRate: number };
export type ServerOrder = { id: string; number: string; partyName: string; status: string; total: string; createdAt: string };
export type Snapshot = { syncedAt: string; customers: Customer[]; products: Product[]; orders: ServerOrder[] };

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const TIMEOUT_MS = 20_000;

async function request(url: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let body: unknown = null;
    try { body = JSON.parse(text); } catch { /* HTML vb.: interpretResponse ayıklar */ }
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

const errorOf = (body: unknown, fallback: string) =>
  typeof body === "object" && body !== null && "error" in body ? String((body as { error: unknown }).error) : fallback;

// --- Oturum: token şifreli depoda (Android Keystore), düz bellekte değil ----
const SESSION_KEY = "session";
export async function loadSession(): Promise<Session | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  return raw ? (JSON.parse(raw) as Session) : null;
}
export const clearSession = () => SecureStore.deleteItemAsync(SESSION_KEY);

export async function login(baseUrl: string, email: string, password: string): Promise<Session> {
  const url = baseUrl.trim().replace(/\/+$/, "");
  const { status, body } = await request(`${url}/api/mobile/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = body as { token?: string; userId?: string; fullName?: string } | null;
  if (status !== 200 || !data?.token || !data.userId) throw new ApiError(errorOf(body, "Sunucu yanıtı anlaşılamadı. Adresi kontrol edin."), status);
  const session = { baseUrl: url, token: data.token, userId: data.userId, fullName: data.fullName ?? "" };
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
  return session;
}

// --- Çevrimdışı veri -------------------------------------------------------
export const scopeOf = (s: Session) => `${s.baseUrl}|${s.userId}`;
const snapshotKey = (s: Session) => `snapshot:${scopeOf(s)}`;

export async function loadSnapshot(s: Session): Promise<Snapshot | null> {
  const raw = await AsyncStorage.getItem(snapshotKey(s));
  return raw ? (JSON.parse(raw) as Snapshot) : null;
}

export async function downloadSnapshot(s: Session): Promise<Snapshot> {
  // Telefon saatiyle damgalanır (sunucu saatiyle fark olsa da sentAt ile tutarlı).
  const syncedAt = new Date().toISOString();
  const { status, body } = await request(`${s.baseUrl}/api/mobile/bootstrap`, { headers: { Authorization: `Bearer ${s.token}` } });
  const data = body as Snapshot | null;
  if (status !== 200 || !Array.isArray(data?.customers)) throw new ApiError(errorOf(body, "Veri indirilemedi."), status);
  const snapshot = { ...data, syncedAt };
  await AsyncStorage.setItem(snapshotKey(s), JSON.stringify(snapshot));
  return snapshot;
}

const QUEUE_KEY = "orders";
export const queue = new OrderQueue({
  load: async () => {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedOrder[]) : [];
  },
  save: (orders) => AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(orders)),
});

export async function sendOrder(s: Session, order: QueuedOrder): Promise<SendResult> {
  const { status, body } = await request(`${s.baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.token}` },
    body: JSON.stringify(order.body),
  });
  return interpretResponse(status, body);
}
