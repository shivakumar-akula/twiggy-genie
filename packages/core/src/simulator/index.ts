import type { OrderStatus } from "@twiggy/shared";

export const ORDER_STAGE_THRESHOLDS_SEC = [
  { status: "PLACED" as const, offsetSec: 0 },
  { status: "ACCEPTED" as const, offsetSec: 20 },
  { status: "PREPARING" as const, offsetSec: 45 },
  { status: "OUT_FOR_DELIVERY" as const, offsetSec: 90 },
  { status: "DELIVERED" as const, offsetSec: 150 },
] as const;

export function computeOrderStatus(
  placedAt: Date,
  cancelledAt: Date | null,
  now: Date = new Date(),
): OrderStatus {
  if (cancelledAt !== null) {
    return "CANCELLED";
  }

  const elapsedSec = (now.getTime() - placedAt.getTime()) / 1000;
  if (elapsedSec < 20) return "PLACED";
  if (elapsedSec < 45) return "ACCEPTED";
  if (elapsedSec < 90) return "PREPARING";
  if (elapsedSec < 150) return "OUT_FOR_DELIVERY";
  return "DELIVERED";
}

export function canCancelOrder(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}

export interface OrderTimelineStep {
  status: OrderStatus;
  at: string;
  reached: boolean;
}

export function buildOrderTimeline(
  placedAt: Date,
  cancelledAt: Date | null,
  now: Date = new Date(),
): OrderTimelineStep[] {
  const placedMs = placedAt.getTime();
  const effectiveEndMs = cancelledAt ? cancelledAt.getTime() : now.getTime();
  const steps: OrderTimelineStep[] = [];

  for (const stage of ORDER_STAGE_THRESHOLDS_SEC) {
    const stageMs = placedMs + stage.offsetSec * 1000;
    const reached = stageMs <= effectiveEndMs;
    if (cancelledAt && !reached) {
      break;
    }
    steps.push({
      status: stage.status,
      at: new Date(stageMs).toISOString(),
      reached,
    });
  }

  if (cancelledAt) {
    steps.push({
      status: "CANCELLED",
      at: cancelledAt.toISOString(),
      reached: true,
    });
  }

  return steps;
}
