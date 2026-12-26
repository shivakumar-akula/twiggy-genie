import type { Diet, OrderStatus, Profile } from "@twiggy/shared";

const TOKEN_STORAGE_KEY = "twiggy_genie_token";
const ACCOUNT_META_KEY = "twiggy_genie_account";

export interface AccountMeta {
  name: string;
  email: string | null;
  isDemo: boolean;
}

export function getStoredAccountMeta(): AccountMeta | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_META_KEY);
    return raw ? (JSON.parse(raw) as AccountMeta) : null;
  } catch {
    return null;
  }
}

export function setStoredAccountMeta(meta: AccountMeta): void {
  try {
    localStorage.setItem(ACCOUNT_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

export function clearStoredAccountMeta(): void {
  try {
    localStorage.removeItem(ACCOUNT_META_KEY);
  } catch {
    // ignore storage errors
  }
}

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export const CUISINES = [
  "All",
  "Biryani",
  "South Indian",
  "North Indian",
  "Chinese",
  "Healthy",
  "Street Food",
  "Seafood",
  "Desserts",
] as const;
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

export interface RestaurantSummary {
  id: string;
  name: string;
  cuisine: string[];
  city: string;
  lat: number;
  lng: number;
  rating: number;
  is_open: boolean;
  open_time: string;
  close_time: string;
  price_band: number;
  description: string;
  distance_km?: number;
  deliverable?: boolean;
  eta_minutes: number | null;
  eta_min?: number | null;
  max_safe_eta_min?: number | null;
  min_price_inr: number | null;
  popular_dish?: { name: string; price_inr: number } | null;
  matching_dish_count: number;
  safe_dish_count?: number;
  total_dish_count?: number;
  has_safe_veg?: boolean;
  is_pure_veg?: boolean;
  incompatible_reason?: string | null;
}

export interface DishItem {
  id: string;
  restaurant_id: string;
  name: string;
  price_paise: number;
  price_inr: number;
  is_veg: boolean;
  is_jain: boolean;
  contains_egg: boolean;
  spice_level: number;
  allergens: string[];
  allergen_data_complete: boolean;
  prep_time_min: number;
  rating: number;
  available: boolean;
  eta_minutes: number;
  eta_min?: number;
}

export interface MenuResponse {
  restaurant: Omit<RestaurantSummary, "min_price_inr" | "popular_dish" | "matching_dish_count" | "safe_dish_count" | "total_dish_count" | "has_safe_veg" | "is_pure_veg" | "incompatible_reason" | "max_safe_eta_min">;
  dishes: DishItem[];
  hidden_for_safety: number;
  total_dish_count?: number;
}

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
  restaurant_name?: string;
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

export class ApiError extends Error {
  status?: number;
  code?: string;
  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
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

export function clearStoredToken(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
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
    const errObj = (data as { error?: { code?: string; message?: string } }).error;
    const msg = errObj?.message ?? (data as { message?: string }).message ?? `Request failed (${res.status})`;
    const code = errObj?.code ?? (data as { code?: string }).code;
    throw new ApiError(msg, res.status, code);
  }
  return data as T;
}

export async function signupApi(input: {
  email: string;
  password: string;
  name: string;
  city: string;
  diet: Diet;
  allergens: string[];
  address: string;
  default_budget?: number | null;
}): Promise<{ token: string; user_id: string; profile: Profile }> {
  return apiFetch("/api/auth/signup", null, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function loginApi(input: {
  email: string;
  password: string;
}): Promise<{ token: string; user_id: string; profile: Profile }> {
  return apiFetch("/api/auth/login", null, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function fetchOrder(token: string, orderId: string): Promise<OrderSnapshot> {
  return apiFetch(`/api/orders/${encodeURIComponent(orderId)}`, token);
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

export function fetchRestaurants(
  token: string,
  params: {
    query?: string;
    cuisine?: string;
    city?: string;
    veg_only?: boolean;
    min_rating?: number;
    max_price?: number;
    max_eta_min?: number;
    limit?: number;
  } = {},
): Promise<{
  city: string;
  restaurants: RestaurantSummary[];
  hidden_for_safety: number;
  total_restaurants?: number;
  total_dishes?: number;
  city_count?: number;
  sanitized_restaurants?: string[];
}> {
  const qs = new URLSearchParams();
  if (params.query) qs.set("query", params.query);
  if (params.cuisine && params.cuisine !== "All") qs.set("cuisine", params.cuisine);
  if (params.city) qs.set("city", params.city);
  if (params.veg_only) qs.set("veg_only", "true");
  if (params.min_rating !== undefined) qs.set("min_rating", String(params.min_rating));
  if (params.max_price !== undefined) qs.set("max_price", String(params.max_price));
  if (params.max_eta_min !== undefined) qs.set("max_eta_min", String(params.max_eta_min));
  qs.set("limit", String(params.limit ?? 120));
  return apiFetch(`/api/restaurants?${qs.toString()}`, token);
}

export function fetchMenu(token: string, restaurantId: string): Promise<MenuResponse> {
  return apiFetch(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`, token);
}

export function addToCartApi(
  token: string,
  input: { restaurant_id: string; dish_id: string; qty: number },
): Promise<CartView> {
  return apiFetch("/api/cart/items", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function setCartItemQtyApi(
  token: string,
  input: { restaurant_id: string; dish_id: string; qty: number },
): Promise<CartView> {
  return apiFetch("/api/cart/items", token, {
    method: "PUT",
    body: JSON.stringify(input),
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

export async function fetchPreferences(token: string): Promise<PreferenceItem[]> {
  const res = await apiFetch<{ preferences: PreferenceItem[] }>("/api/preferences", token);
  return res.preferences;
}

export async function fetchGuardrailEvents(token: string): Promise<GuardrailEventItem[]> {
  const res = await apiFetch<{ events: GuardrailEventItem[] }>("/api/guardrail-events", token);
  return res.events;
}

export interface GroupMember {
  id: string;
  display_name: string;
  diet: Diet;
  allergens: string[];
  joined_at: string;
}

export interface GroupItem {
  id: string;
  member_id: string;
  member_name: string;
  dish_id: string;
  dish_name: string;
  price_paise: number;
  price_inr: number;
  qty: number;
  line_total_paise: number;
  line_total_inr: number;
}

export interface GroupOrderView {
  token: string;
  owner_id: string;
  host_city?: string;
  max_delivery_radius_km?: number;
  expires_at: string;
  created_at: string;
  restaurant: { id: string; name: string; city: string; cuisine: string[]; is_open: boolean; distance_km?: number; deliverable?: boolean } | null;
  members: GroupMember[];
  effective_diet: Diet;
  effective_allergens: string[];
  items: GroupItem[];
  total_paise: number;
  total_inr: number;
}

export interface CreateGroupOrderResponse {
  token: string;
  share_url: string;
  owner_member_id: string;
  group: GroupOrderView;
}

export interface GroupCatalogRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string[];
  rating: number;
  is_open: boolean;
  description: string;
  distance_km?: number;
  deliverable?: boolean;
  safe_dish_count?: number;
}

export interface GroupCatalogDish {
  id: string;
  restaurant_id: string;
  name: string;
  price_inr: number;
  is_veg: boolean;
  is_jain: boolean;
  contains_egg: boolean;
  spice_level: number;
  allergen_data_complete: boolean;
}

export interface GroupCatalogResponse {
  host_city?: string;
  effective_diet: Diet;
  effective_allergens: string[];
  restaurant?: GroupCatalogRestaurant;
  restaurants?: GroupCatalogRestaurant[];
  dishes?: GroupCatalogDish[];
  hidden_for_safety: number;
}

export function createGroupOrderApi(token: string): Promise<CreateGroupOrderResponse> {
  return apiFetch("/api/group", token, { method: "POST" });
}

export function fetchGroupOrder(groupToken: string): Promise<GroupOrderView> {
  return apiFetch(`/api/group/${encodeURIComponent(groupToken)}`, null);
}

export function fetchGroupCatalog(groupToken: string, restaurantId?: string): Promise<GroupCatalogResponse> {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : "";
  return apiFetch(`/api/group/${encodeURIComponent(groupToken)}/catalog${qs}`, null);
}

export function joinGroupOrderApi(
  groupToken: string,
  input: { display_name: string; diet: Diet; allergens: string[] },
): Promise<{ member_id: string; effective_diet: Diet; effective_allergens: string[]; group: GroupOrderView }> {
  return apiFetch(`/api/group/${encodeURIComponent(groupToken)}/join`, null, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function addGroupItemApi(
  groupToken: string,
  input: { member_id: string; dish_id: string; qty: number },
): Promise<GroupOrderView> {
  return apiFetch(`/api/group/${encodeURIComponent(groupToken)}/items`, null, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function loadGroupIntoCartApi(authToken: string, groupToken: string): Promise<CartView> {
  return apiFetch(`/api/group/${encodeURIComponent(groupToken)}/load-into-cart`, authToken, {
    method: "POST",
  });
}

export function switchGroupRestaurantApi(groupToken: string, restaurantId: string | null): Promise<GroupOrderView> {
  return apiFetch(`/api/group/${encodeURIComponent(groupToken)}/switch-restaurant`, null, {
    method: "POST",
    body: JSON.stringify({ restaurant_id: restaurantId }),
  });
}

export interface PersistedTraceItem {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  latency_ms?: number;
  guardrail_code?: string;
  source?: "MCP" | "REST";
  timestamp: string;
}

export async function fetchTraces(token: string): Promise<PersistedTraceItem[]> {
  const res = await apiFetch<{ traces: PersistedTraceItem[] }>("/api/traces", token);
  return res.traces;
}

export interface EvalMetrics {
  task_success_count: number;
  task_success_rate: number;
  constraint_violations_total: number;
  constraint_violations: Record<string, number>;
  avg_tool_calls: number;
  p50_latency_ms: number;
  p95_latency_ms: number;
  total_cost_inr: number;
  avg_cost_inr: number;
  errors?: number;
}

export interface EvalRunSummary {
  mode: string;
  timestamp: string;
  model: string;
  intent_count: number;
  metrics: EvalMetrics;
}

export interface EvalFailureItem {
  id: string;
  suite: string;
  prompt: string;
  failure_reason: string;
  violations: Record<string, number>;
  v2_pass: boolean;
}

export interface EvalReportResponse {
  methodology: {
    intents_total: number;
    suites: Record<string, number>;
    model: string;
    reproduce_command: string;
  };
  baseline: EvalRunSummary;
  hardened: EvalRunSummary;
  real_failures: EvalFailureItem[];
  story: {
    headline_id: string;
    title: string;
    dish: string;
    profile: string;
    prompt: string;
    what_happened: string;
    root_cause: string;
    fix: string;
    outcome: string;
  };
}

export function fetchEvalReport(): Promise<EvalReportResponse> {
  return apiFetch<EvalReportResponse>("/api/evals/report", null);
}
