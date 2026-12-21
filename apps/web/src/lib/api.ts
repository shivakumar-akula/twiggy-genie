import type { Diet, OrderStatus, Profile } from "@twiggy/shared";

const TOKEN_STORAGE_KEY = "twiggy_genie_token";

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export const COMMON_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
  "fish",
] as const;

export interface CartItem {
  dish_id: string;
  name: string;
  qty: number;
  price_paise: number;
  price_inr: number;
  line_total_paise: number;
  line_total_inr: number;
}

export interface CartView {
  cart_id: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    is_open: boolean;
  } | null;
  items: CartItem[];
  total_paise: number;
  total_inr: number;
  eta_minutes: number | null;
  updated_at: string | null;
}

export interface PreviewOrderResponse {
  confirmation_id: string;
  expires_at: string;
  restaurant: { id: string; name: string; city: string; is_open: boolean };
  items: CartItem[];
  total_paise: number;
  total_inr: number;
  eta_minutes: number;
  requires_high_value_ack: boolean;
  warnings: string[];
}

export interface OrderSnapshot {
  id: string;
  restaurant_id: string;
  total_paise: number;
  total_inr: number;
  status: OrderStatus;
  can_cancel: boolean;
  address_snapshot: string;
  placed_at: string;
  eta_minutes: number;
  high_value_acked: boolean;
  cancelled_at: string | null;
  items: Array<{
    dish_id: string;
    name: string;
    price_paise: number;
    price_inr: number;
    qty: number;
  }>;
  timeline: Array<{ status: OrderStatus; at: string; reached: boolean }>;
  events: Array<{ id: string; status: string; at: string }>;
}

export interface PreferenceItem {
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  price_paise: number;
  price_inr: number;
  times_ordered: number;
}

export interface GuardrailEventItem {
  id: string;
  tool: string;
  code: string;
  detail: Record<string, unknown>;
  at: string;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // ignore storage errors
  }
}

async function apiFetch<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { message?: string }).message ?? `HTTP ${res.status}`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = (data as { code?: string }).code;
    throw err;
  }
  return data as T;
}

export async function mintEvalToken(input: {
  diet: Diet;
  allergens: string[];
  city: string;
  budget?: number | null;
  address?: string;
}): Promise<{ token: string; user_id: string; profile: Profile }> {
  return apiFetch("/api/eval/token", null, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchProfile(token: string): Promise<Profile> {
  return apiFetch("/api/profile", token);
}

export function updateProfileApi(
  token: string,
  patch: Partial<{
    diet: Diet;
    allergens: string[];
    city: string;
    address: string;
    default_budget: number | null;
  }>,
): Promise<Profile> {
  return apiFetch("/api/profile", token, {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

export function fetchCart(token: string): Promise<CartView> {
  return apiFetch("/api/cart", token);
}

export function clearCartApi(token: string): Promise<{ cleared: true }> {
  return apiFetch("/api/cart", token, { method: "DELETE" });
}

export function previewOrderApi(token: string): Promise<PreviewOrderResponse> {
  return apiFetch("/api/cart/preview", token, { method: "POST" });
}

export function placeOrderApi(
  token: string,
  confirmationId: string,
  acknowledgeHighValue = false,
): Promise<OrderSnapshot & { replayed: boolean }> {
  return apiFetch("/api/orders/place", token, {
    method: "POST",
    body: JSON.stringify({
      confirmation_id: confirmationId,
      acknowledge_high_value: acknowledgeHighValue,
    }),
  });
}

export function cancelOrderApi(token: string, orderId: string): Promise<OrderSnapshot> {
  return apiFetch(`/api/orders/${orderId}/cancel`, token, { method: "POST" });
}

export async function fetchOrders(token: string): Promise<OrderSnapshot[]> {
  const res = await apiFetch<{ orders: OrderSnapshot[] }>("/api/orders", token);
  return res.orders;
}

export function fetchOrder(token: string, orderId: string): Promise<OrderSnapshot> {
  return apiFetch(`/api/orders/${orderId}`, token);
}

export async function fetchPreferences(token: string): Promise<PreferenceItem[]> {
  const res = await apiFetch<{ preferences: PreferenceItem[] }>("/api/preferences", token);
  return res.preferences;
}

export async function fetchGuardrailEvents(token: string): Promise<GuardrailEventItem[]> {
  const res = await apiFetch<{ events: GuardrailEventItem[] }>("/api/guardrail-events", token);
  return res.events;
}
