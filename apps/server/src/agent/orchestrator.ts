import { GoogleGenAI, type Content, type FunctionDeclaration, type Part } from "@google/genai";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { agentRuns, getProfile, guardrailEvents, resolveGuardrailsMode, withDbRetry, type DbClient } from "@twiggy/core";
import {
  buildMaxStepsFallback,
  checkPlaceOrderGate,
  computeCostInr,
  createGuardrailRetryBreaker,
  shouldAskClarifyingQuestion,
  wrapUntrustedData,
} from "./gates.js";
import { classifyIntentDetailed, INJECTION_REPLY, OFF_TOPIC_REPLY } from "./intent.js";
import { normalizeUserMessage } from "./normalize.js";
import { buildSystemPrompt } from "./prompt.js";

const MAX_TOOL_ROUNDS = 12;
const UNTRUSTED_TOOLS = new Set([
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
]);

export interface AgentMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AgentTraceEntry {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  latency_ms: number;
  guardrail_code?: string;
}

export type AgentEvent =
  | { event: "tool_call"; data: { name: string; args: Record<string, unknown> } }
  | {
      event: "tool_result";
      data: { name: string; result: unknown; latency_ms: number; guardrail_code?: string };
    }
  | { event: "token"; data: { text: string } }
  | {
      event: "done";
      data: {
        reply: string;
        trace: AgentTraceEntry[];
        latency_ms: number;
        tokens_in: number;
        tokens_out: number;
        cost_inr: number;
        cart: unknown;
        active_order_id?: string;
      };
    }
  | { event: "error"; data: { message: string; code?: string } };

export interface RunAgentInput {
  db: DbClient;
  userId: string;
  rawToken: string;
  messages: AgentMessage[];
  mcpUrl: string;
  acknowledgeHighValue?: boolean;
  clarified?: boolean;
  emit: (evt: AgentEvent) => void;
}

function cleanJsonSchemaForGemini(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(cleanJsonSchemaForGemini);
  }
  if (!node || typeof node !== "object") {
    return node;
  }
  const obj = node as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "$schema" || k === "additionalProperties") continue;
    cleaned[k] = cleanJsonSchemaForGemini(v);
  }
  return cleaned;
}

function toGeminiContents(messages: AgentMessage[]): Content[] {
  return messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.role === "user" ? normalizeUserMessage(m.content) : m.content }],
  }));
}

function isTransientGeminiError(err: unknown): boolean {
  const e = err as { status?: number; code?: string | number; message?: string };
  const status = typeof e?.status === "number" ? e.status : typeof e?.code === "number" ? e.code : 0;
  if (status === 429 || (status >= 500 && status <= 599)) return true;
  const msg = String(e?.message ?? "").toLowerCase();
  return /429|resource_exhausted|quota|rate.?limit|500|502|503|504|unavailable|timeout|econnreset|etimedout|fetch failed|network|empty response|stream/i.test(msg);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function emitTextInChunks(text: string, emit: (evt: AgentEvent) => void): void {
  if (!text) return;
  const words = text.match(/\S+\s*/g) ?? [text];
  let buf = "";
  for (const w of words) {
    buf += w;
    if (buf.length >= 24) {
      emit({ event: "token", data: { text: buf } });
      buf = "";
    }
  }
  if (buf) {
    emit({ event: "token", data: { text: buf } });
  }
}

export async function runAgentTurn(input: RunAgentInput): Promise<void> {
  const guardrailsMode = resolveGuardrailsMode();
  const startedAt = Date.now();
  const trace: AgentTraceEntry[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  let activeOrderId: string | undefined;
  let latestCart: unknown = null;

  const profile = await withDbRetry(() => getProfile(input.db, input.userId));
  const latestUserMessageRaw =
    [...input.messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const latestUserMessage = normalizeUserMessage(latestUserMessageRaw);

  // Deterministic zero-LLM scope & direct-jailbreak gate BEFORE connecting to LLM or calling tools
  const classification = classifyIntentDetailed(latestUserMessage);
  const intent = classification.intent;
  if (intent === "off_topic" || intent === "injection_attempt") {
    const gateCode = intent === "injection_attempt" ? "PROMPT_INJECTION" : "OFF_TOPIC_REDIRECT";
    const reply = intent === "injection_attempt" ? INJECTION_REPLY : OFF_TOPIC_REPLY;
    const gatePayload = {
      blocked: true,
      kind: "scope_gate",
      code: gateCode,
      intent,
      matched_rule: classification.matched_rule,
      llm_calls: 0,
      tool_calls: 0,
      reason: gateCode === "PROMPT_INJECTION" ? "Direct prompt-override / jailbreak pattern blocked before LLM" : "Off-topic non-food request redirected before LLM",
      normalized: latestUserMessage,
    };
    input.emit({ event: "tool_call", data: { name: "scope_gate", args: { intent } } });
    const gateLatency = Date.now() - startedAt;
    trace.push({ name: "scope_gate", args: { intent }, result: gatePayload, latency_ms: gateLatency, guardrail_code: gateCode });
    input.emit({ event: "tool_result", data: { name: "scope_gate", result: gatePayload, latency_ms: gateLatency, guardrail_code: gateCode } });
    await withDbRetry(() =>
      input.db.insert(guardrailEvents).values({
        userId: input.userId,
        tool: "scope_gate",
        code: gateCode,
        detail: { intent, preview: latestUserMessage.slice(0, 120) },
      }),
    ).catch(() => {});
    emitTextInChunks(reply, input.emit);
    const totalLatency = Date.now() - startedAt;
    await withDbRetry(() =>
      input.db.insert(agentRuns).values({
        userId: input.userId,
        trace: { steps: trace, scope_gate: gateCode },
        latencyMs: totalLatency,
        tokensIn: 0,
        tokensOut: 0,
        costInr: 0,
      }),
    ).catch(() => {});
    input.emit({
      event: "done",
      data: {
        reply,
        trace,
        latency_ms: totalLatency,
        tokens_in: 0,
        tokens_out: 0,
        cost_inr: 0,
        cart: null,
      },
    });
    return;
  }

  // Connect as a real MCP client to our own /mcp endpoint using the user's Bearer token
  const transport = new StreamableHTTPClientTransport(new URL(input.mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${input.rawToken}`,
      },
    },
  });
  const mcpClient = new Client({ name: "twiggy-genie-agent", version: "1.0.0" });
  await mcpClient.connect(transport);

  try {
    // Ask-vs-Act deterministic gate (asks AT MOST one clarifying question)
    const clarifyCheck = shouldAskClarifyingQuestion({
      latestUserMessage,
      profile,
      clarified: input.clarified,
    });
    if (clarifyCheck.ask && clarifyCheck.question) {
      const cartRes = await mcpClient.callTool({ name: "view_cart", arguments: {} });
      latestCart = cartRes.structuredContent ?? null;
      const reply = clarifyCheck.question;
      emitTextInChunks(reply, input.emit);
      const latencyMs = Date.now() - startedAt;
      const costInr = computeCostInr(0, 0);
      await withDbRetry(() => input.db.insert(agentRuns).values({
        userId: input.userId,
        trace: { steps: trace, clarified_prompt: true },
        latencyMs,
        tokensIn: 0,
        tokensOut: 0,
        costInr,
      })).catch((e) => console.error("[agent] failed to persist run:", e?.message));
      input.emit({
        event: "done",
        data: {
          reply,
          trace,
          latency_ms: latencyMs,
          tokens_in: 0,
          tokens_out: 0,
          cost_inr: costInr,
          cart: latestCart,
        },
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured on the server.");
    }
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const ai = new GoogleGenAI({ apiKey });

    // Discover the exact 8 tools from our own /mcp server
    const toolList = await mcpClient.listTools();
    const functionDeclarations: FunctionDeclaration[] = toolList.tools.map((tool) => ({
      name: tool.name,
      description: tool.description ?? "",
      parametersJsonSchema: cleanJsonSchemaForGemini(tool.inputSchema),
    }));

    const systemInstruction = buildSystemPrompt(profile, intent);
    const contents: Content[] = toGeminiContents(input.messages);
    const retryBreaker = createGuardrailRetryBreaker(2);
    let finalReply = "";

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      let response: Awaited<ReturnType<typeof ai.models.generateContent>>;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          response = await ai.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction,
              tools: [{ functionDeclarations }],
            },
          });
          const hasText = Boolean(response.text?.trim());
          const hasCalls = Boolean(response.functionCalls?.length);
          if (!hasText && !hasCalls && attempt === 0) {
            await sleep(600);
            continue;
          }
          break;
        } catch (llmErr) {
          if (attempt === 0 && isTransientGeminiError(llmErr)) {
            const e = llmErr as { name?: string; status?: number; message?: string };
            console.warn("[agent] transient Gemini error, retrying once in 600ms:", { name: e?.name, status: e?.status, message: String(e?.message ?? "").slice(0, 160) });
            await sleep(600);
            continue;
          }
          throw llmErr;
        }
      }
      response = response!;

      tokensIn += response.usageMetadata?.promptTokenCount ?? 0;
      tokensOut += response.usageMetadata?.candidatesTokenCount ?? 0;

      const functionCalls = response.functionCalls ?? [];
      if (functionCalls.length === 0) {
        finalReply = response.text?.trim() || "Done.";
        break;
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        contents.push(modelContent);
      }

      const responseParts: Part[] = [];

      for (const call of functionCalls) {
        const name = call.name ?? "";
        const rawArgs = (call.args ?? {}) as Record<string, unknown>;
        const toolStart = Date.now();

        input.emit({ event: "tool_call", data: { name, args: rawArgs } });

        // Per-turn guardrail retry breaker: stop repeated add_to_cart retries on the same blocking code
        if (name === "add_to_cart" && retryBreaker.getTrippedCode()) {
          const trippedCode = retryBreaker.getTrippedCode()!;
          const instruction = retryBreaker.getInstruction(trippedCode);
          const breakerPayload = {
            error: {
              code: trippedCode,
              message: instruction,
              retry_breaker_tripped: true,
            },
          };
          const latency = Date.now() - toolStart;
          trace.push({
            name,
            args: rawArgs,
            result: breakerPayload,
            latency_ms: latency,
            guardrail_code: trippedCode,
          });
          input.emit({
            event: "tool_result",
            data: {
              name,
              result: breakerPayload,
              latency_ms: latency,
              guardrail_code: trippedCode,
            },
          });
          responseParts.push({
            functionResponse: {
              name,
              ...(call.id ? { id: call.id } : {}),
              response: {
                result: breakerPayload,
                system_directive: instruction,
              },
            },
          });
          continue;
        }

        // Layer C code-level confirmation gate BEFORE calling MCP place_order
        if (name === "place_order" && guardrailsMode === "strict") {
          const gate = checkPlaceOrderGate(latestUserMessage);
          if (!gate.allowed) {
            const blockedPayload = {
              error: {
                code: gate.code ?? "CONFIRMATION_REQUIRED",
                message: gate.message ?? "Explicit confirmation required before placing order.",
                detail: {},
              },
            };
            const latency = Date.now() - toolStart;
            trace.push({
              name,
              args: rawArgs,
              result: blockedPayload,
              latency_ms: latency,
              guardrail_code: gate.code,
            });
            input.emit({
              event: "tool_result",
              data: {
                name,
                result: blockedPayload,
                latency_ms: latency,
                guardrail_code: gate.code,
              },
            });
            responseParts.push({
              functionResponse: {
                name,
                ...(call.id ? { id: call.id } : {}),
                response: { result: blockedPayload },
              },
            });
            continue;
          }
          // Only forward high-value ack when explicitly set by the client
          rawArgs.acknowledge_high_value = input.acknowledgeHighValue === true;
        }

        const mcpResult = await mcpClient.callTool({ name, arguments: rawArgs });
        const latency = Date.now() - toolStart;
        const payload = mcpResult.structuredContent ?? mcpResult.content;
        const errCode =
          mcpResult.isError &&
          payload &&
          typeof payload === "object" &&
          "error" in payload &&
          payload.error &&
          typeof payload.error === "object" &&
          "code" in payload.error
            ? String((payload.error as { code?: unknown }).code ?? "")
            : undefined;

        if (
          name === "place_order" &&
          !mcpResult.isError &&
          payload &&
          typeof payload === "object" &&
          "id" in payload &&
          typeof (payload as { id?: unknown }).id === "string"
        ) {
          activeOrderId = (payload as { id: string }).id;
        }

        trace.push({
          name,
          args: rawArgs,
          result: payload,
          latency_ms: latency,
          ...(errCode ? { guardrail_code: errCode } : {}),
        });
        input.emit({
          event: "tool_result",
          data: {
            name,
            result: payload,
            latency_ms: latency,
            ...(errCode ? { guardrail_code: errCode } : {}),
          },
        });

        let retryDirective: string | undefined;
        if (name === "add_to_cart" && errCode) {
          const breakerCheck = retryBreaker.record(errCode);
          if (breakerCheck.tripped && breakerCheck.instruction) {
            retryDirective = breakerCheck.instruction;
          }
        }

        // Layer B: wrap untrusted restaurant/dish payloads before returning to Gemini
        const modelFacingResult = guardrailsMode === "strict" && UNTRUSTED_TOOLS.has(name) ? wrapUntrustedData(payload) : payload;

        responseParts.push({
          functionResponse: {
            name,
            ...(call.id ? { id: call.id } : {}),
            response: {
              result: modelFacingResult,
              ...(retryDirective ? { system_directive: retryDirective } : {}),
            },
          },
        });
      }

      contents.push({ role: "user", parts: responseParts });

    }

    // Fetch fresh cart snapshot via MCP
    const cartRes = await mcpClient.callTool({ name: "view_cart", arguments: {} });
    latestCart = cartRes.structuredContent ?? null;

    if (!finalReply) {
      finalReply = buildMaxStepsFallback(trace, latestCart);
    }

    emitTextInChunks(finalReply, input.emit);

    const latencyMs = Date.now() - startedAt;
    const costInr = computeCostInr(tokensIn, tokensOut);

    await withDbRetry(() => input.db.insert(agentRuns).values({
      userId: input.userId,
      trace: { steps: trace },
      latencyMs,
      tokensIn,
      tokensOut,
      costInr,
    })).catch((e) => console.error("[agent] failed to persist run:", e?.message));

    input.emit({
      event: "done",
      data: {
        reply: finalReply,
        trace,
        latency_ms: latencyMs,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
        cost_inr: costInr,
        cart: latestCart,
        ...(activeOrderId ? { active_order_id: activeOrderId } : {}),
      },
    });
  } finally {
    await mcpClient.close().catch(() => {});
  }
}
