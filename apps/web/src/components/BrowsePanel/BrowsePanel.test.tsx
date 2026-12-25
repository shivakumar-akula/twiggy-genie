import { beforeEach, describe, expect, it, vi } from "vitest";

interface HookSlot {
  type: string;
  value: unknown;
  deps?: unknown[];
}

const runtime = vi.hoisted(() => ({
  slots: [] as HookSlot[],
  cursor: 0,
  firstPassCount: null as number | null,
  hookTypesFirstPass: [] as string[],
  effects: [] as Array<() => void>,
  reset() {
    this.slots = [];
    this.cursor = 0;
    this.firstPassCount = null;
    this.hookTypesFirstPass = [];
    this.effects = [];
  },
  record(type: string) {
    const idx = this.cursor++;
    if (this.firstPassCount !== null) {
      if (this.hookTypesFirstPass[idx] !== type) {
        throw new Error(
          `React Rules of Hooks violation (error #300/#310): expected ${this.hookTypesFirstPass[idx] ?? "no hook"} at slot ${idx}, got ${type}`,
        );
      }
    } else {
      this.hookTypesFirstPass.push(type);
    }
    return idx;
  },
  finishRender() {
    if (this.firstPassCount === null) {
      this.firstPassCount = this.cursor;
    } else if (this.cursor < this.firstPassCount) {
      throw new Error(
        `Rendered fewer hooks than expected (React error #300): got ${this.cursor}, expected ${this.firstPassCount}`,
      );
    } else if (this.cursor > this.firstPassCount) {
      throw new Error(
        `Rendered more hooks than during the previous render (React error #310): got ${this.cursor}, expected ${this.firstPassCount}`,
      );
    }
    this.cursor = 0;
  },
}));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useState: (init: unknown) => {
      const idx = runtime.record("useState");
      if (!runtime.slots[idx]) {
        runtime.slots[idx] = {
          type: "useState",
          value: typeof init === "function" ? (init as () => unknown)() : init,
        };
      }
      const slot = runtime.slots[idx]!;
      const setState = (next: unknown) => {
        slot.value = typeof next === "function" ? (next as (prev: unknown) => unknown)(slot.value) : next;
      };
      return [slot.value, setState];
    },
    useEffect: (fn: () => void) => {
      const idx = runtime.record("useEffect");
      if (!runtime.slots[idx]) {
        runtime.slots[idx] = { type: "useEffect", value: fn };
        runtime.effects.push(fn);
      }
    },
    useMemo: (factory: () => unknown, deps: unknown[]) => {
      const idx = runtime.record("useMemo");
      const prev = runtime.slots[idx];
      const changed = !prev || !prev.deps || prev.deps.length !== deps.length || deps.some((d, i) => !Object.is(d, prev.deps![i]));
      if (changed) {
        runtime.slots[idx] = { type: "useMemo", value: factory(), deps };
      }
      return runtime.slots[idx]!.value;
    },
    useCallback: (fn: unknown) => {
      const idx = runtime.record("useCallback");
      runtime.slots[idx] = { type: "useCallback", value: fn };
      return fn;
    },
    useRef: (init: unknown) => {
      const idx = runtime.record("useRef");
      if (!runtime.slots[idx]) {
        runtime.slots[idx] = { type: "useRef", value: { current: init } };
      }
      return runtime.slots[idx]!.value;
    },
  };
});

vi.mock("../../lib/api", () => ({
  CITIES: ["Bengaluru", "Mumbai"],
  CUISINES: ["All", "South Indian", "Desserts"],
  fetchRestaurants: vi.fn(),
  fetchMenu: vi.fn(),
}));

import { BrowsePanel } from "./BrowsePanel";

const MOCK_RESTAURANTS = [
  {
    id: "R001",
    name: "MTR Express",
    city: "Bengaluru",
    cuisine: ["South Indian"],
    description: "Classic dosas",
    rating: 4.6,
    is_open: true,
    eta_minutes: 28,
    min_price_inr: 120,
    popular_dish: { name: "Masala Dosa", price_inr: 120 },
    matching_dish_count: 2,
    safe_dish_count: 2,
    total_dish_count: 2,
    deliverable: true,
    has_safe_veg: true,
    is_pure_veg: true,
  },
];

const MOCK_MENU = {
  restaurant: {
    id: "R001",
    name: "MTR Express",
    city: "Bengaluru",
    cuisine: ["South Indian"],
    description: "Classic dosas",
    rating: 4.6,
    is_open: true,
    eta_minutes: 28,
    deliverable: true,
  },
  dishes: [
    {
      id: "D0001",
      name: "Masala Dosa",
      price_inr: 120,
      is_veg: true,
      is_jain: false,
      contains_egg: false,
      spice_level: 2,
      allergens: ["dairy"],
      allergen_data_complete: true,
      eta_min: 28,
    },
    {
      id: "D0002",
      name: "Idli Sambar",
      price_inr: 90,
      is_veg: true,
      is_jain: true,
      contains_egg: false,
      spice_level: 1,
      allergens: [],
      allergen_data_complete: true,
      eta_min: 24,
    },
  ],
  hidden_for_safety: 0,
  total_dish_count: 2,
};

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object" && "props" in node) {
    return collectText((node as { props?: { children?: unknown } }).props?.children);
  }
  return "";
}

function findButton(node: unknown, matcher: (text: string) => boolean): { props: { onClick?: () => void } } | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findButton(item, matcher);
      if (hit) return hit;
    }
    return null;
  }
  const el = node as { type?: unknown; props?: { children?: unknown; onClick?: () => void } };
  if (el.type === "button" && matcher(collectText(el.props?.children))) {
    return { props: el.props ?? {} };
  }
  return findButton(el.props?.children, matcher);
}

describe("BrowsePanel Rules of Hooks regression (error #300)", () => {
  beforeEach(() => {
    runtime.reset();
  });

  it("keeps identical hook count & order transitioning grid -> menu -> grid", () => {
    const props = {
      token: "tok-test",
      userCity: "Bengaluru",
      diet: "veg",
      allergens: [],
      refreshKey: 0,
      cart: null,
      actionBusy: false,
      onAddDish: vi.fn(),
      onSetQty: vi.fn(),
      onOpenProfile: vi.fn(),
    };

    const render = () => {
      const tree = BrowsePanel(props);
      runtime.finishRender();
      return tree;
    };

    // Pass 1: initial empty grid
    render();
    const initialHookCount = runtime.firstPassCount!;
    expect(initialHookCount).toBeGreaterThan(10);

    // Populate restaurants state (slot index 8) & loading=false (slot index 9)
    const restaurantsSlot = runtime.slots.find((s) => Array.isArray(s.value));
    expect(restaurantsSlot).toBeDefined();
    restaurantsSlot!.value = MOCK_RESTAURANTS;
    const loadingSlot = runtime.slots.find((s) => s.value === true);
    expect(loadingSlot).toBeDefined();
    loadingSlot!.value = false;

    // Pass 2: grid view with restaurant card
    const gridTree = render();
    expect(collectText(gridTree)).toContain("MTR Express");

    // Click restaurant card -> transitions selectedRestId to "R001"
    const restBtn = findButton(gridTree, (t) => t.includes("MTR Express"));
    expect(restBtn?.props.onClick).toBeTypeOf("function");
    restBtn!.props.onClick!();

    // Pass 3: menu loading state (would throw React error #300 before fix!)
    const menuLoadingTree = render();
    expect(collectText(menuLoadingTree)).toContain("Back to restaurants");

    // Populate menu data (slot 10=error, slot 11=selectedRestId, slot 12=menu, slot 13=menuLoading)
    const selectedIdx = runtime.slots.findIndex((x) => x.value === "R001");
    expect(selectedIdx).toBe(11);
    runtime.slots[selectedIdx + 1]!.value = MOCK_MENU;
    runtime.slots[selectedIdx + 2]!.value = false;

    // Pass 4: full menu view with dishes
    const menuTree = render();
    const menuText = collectText(menuTree);
    expect(menuText).toContain("Masala Dosa");
    expect(menuText).toContain("Idli Sambar");

    // Click "Back to restaurants" -> transitions back to grid view
    const backBtn = findButton(menuTree, (t) => t.includes("Back to restaurants"));
    expect(backBtn?.props.onClick).toBeTypeOf("function");
    backBtn!.props.onClick!();

    // Pass 5: back to grid view cleanly
    const returnedGridTree = render();
    expect(collectText(returnedGridTree)).toContain("MTR Express");
  });
});
