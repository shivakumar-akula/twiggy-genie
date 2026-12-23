import type { CartView, OrderSnapshot } from "./api";

export interface AgentMessageParam {
  role: "user" | "assistant";
  content: string;
}

export interface TraceEntry {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  latency_ms?: number;
  guardrail_code?: string;
  source?: "MCP" | "REST";
  timestamp: string;
}

export interface AgentDonePayload {
  reply: string;
  trace: Array<{
    name: string;
    args: Record<string, unknown>;
    result: unknown;
    latency_ms: number;
    guardrail_code?: string;
  }>;
  latency_ms: number;
  tokens_in: number;
  tokens_out: number;
  cost_inr: number;
  cart: CartView | null;
  active_order_id?: string;
}

export interface StreamAgentCallbacks {
  onToolCall: (data: { name: string; args: Record<string, unknown> }) => void;
  onToolResult: (data: {
    name: string;
    result: unknown;
    latency_ms: number;
    guardrail_code?: string;
  }) => void;
  onToken: (text: string) => void;
  onDone: (payload: AgentDonePayload) => void;
  onError: (err: { message: string; code?: string }) => void;
}

export async function streamAgentChat(
  token: string,
  body: {
    messages: AgentMessageParam[];
    acknowledge_high_value?: boolean;
    clarified?: boolean;
  },
  callbacks: StreamAgentCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch("/agent/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => "");
    callbacks.onError({ message: errText || `HTTP ${res.status}` });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processBlock = (block: string) => {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;

    let payload: unknown;
    try {
      payload = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }

    if (eventName === "tool_call") {
      callbacks.onToolCall(payload as { name: string; args: Record<string, unknown> });
    } else if (eventName === "tool_result") {
      callbacks.onToolResult(
        payload as { name: string; result: unknown; latency_ms: number; guardrail_code?: string },
      );
    } else if (eventName === "token") {
      callbacks.onToken((payload as { text: string }).text);
    } else if (eventName === "done") {
      callbacks.onDone(payload as AgentDonePayload);
    } else if (eventName === "error") {
      callbacks.onError(payload as { message: string; code?: string });
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\n\n/);
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      if (part.trim()) processBlock(part);
    }
  }
  if (buffer.trim()) {
    processBlock(buffer);
  }
}

export function openOrderStream(
  token: string,
  orderId: string,
  onUpdate: (snapshot: OrderSnapshot) => void,
  onClose?: () => void,
): () => void {
  const url = `/api/orders/${encodeURIComponent(orderId)}/stream?token=${encodeURIComponent(token)}`;
  const es = new EventSource(url);

  es.addEventListener("order_status", (event) => {
    try {
      const data = JSON.parse((event as MessageEvent<string>).data) as OrderSnapshot;
      onUpdate(data);
      if (data.status === "DELIVERED" || data.status === "CANCELLED") {
        es.close();
        onClose?.();
      }
    } catch {
      // ignore malformed event
    }
  });

  es.onerror = () => {
    es.close();
    onClose?.();
  };

  return () => {
    es.close();
  };
}
