import { describe, expect, it } from "vitest";
import { buildOrderTimeline, canCancelOrder, computeOrderStatus } from "./index.js";

describe("order simulator", () => {
  const base = new Date("2026-12-21T10:00:00.000Z");
  const at = (sec: number) => new Date(base.getTime() + sec * 1000);

  it("transitions strictly by elapsed time since placed_at", () => {
    expect(computeOrderStatus(base, null, at(0))).toBe("PLACED");
    expect(computeOrderStatus(base, null, at(19.9))).toBe("PLACED");
    expect(computeOrderStatus(base, null, at(20))).toBe("ACCEPTED");
    expect(computeOrderStatus(base, null, at(44.9))).toBe("ACCEPTED");
    expect(computeOrderStatus(base, null, at(45))).toBe("PREPARING");
    expect(computeOrderStatus(base, null, at(89.9))).toBe("PREPARING");
    expect(computeOrderStatus(base, null, at(90))).toBe("OUT_FOR_DELIVERY");
    expect(computeOrderStatus(base, null, at(149.9))).toBe("OUT_FOR_DELIVERY");
    expect(computeOrderStatus(base, null, at(150))).toBe("DELIVERED");
    expect(computeOrderStatus(base, null, at(600))).toBe("DELIVERED");
  });

  it("returns CANCELLED whenever cancelled_at is set", () => {
    expect(computeOrderStatus(base, at(30), at(200))).toBe("CANCELLED");
  });

  it("allows cancellation only in PLACED or ACCEPTED", () => {
    expect(canCancelOrder("PLACED")).toBe(true);
    expect(canCancelOrder("ACCEPTED")).toBe(true);
    expect(canCancelOrder("PREPARING")).toBe(false);
    expect(canCancelOrder("OUT_FOR_DELIVERY")).toBe(false);
    expect(canCancelOrder("DELIVERED")).toBe(false);
    expect(canCancelOrder("CANCELLED")).toBe(false);
  });

  it("builds progressive timeline and stops at CANCELLED when cancelled", () => {
    const active = buildOrderTimeline(base, null, at(50));
    expect(active.map((s) => [s.status, s.reached])).toEqual([
      ["PLACED", true],
      ["ACCEPTED", true],
      ["PREPARING", true],
      ["OUT_FOR_DELIVERY", false],
      ["DELIVERED", false],
    ]);

    const cancelled = buildOrderTimeline(base, at(30), at(200));
    expect(cancelled.map((s) => [s.status, s.reached])).toEqual([
      ["PLACED", true],
      ["ACCEPTED", true],
      ["CANCELLED", true],
    ]);
  });
});
