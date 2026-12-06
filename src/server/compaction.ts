/**
 * THE COMPACTION SERVICE (owner round 14, 2026-10-05): the trigger
 * plumbing around core/compaction's pure cuts and markers.
 *
 * TOPOLOGY (why this is simple): question and problem poses TERMINATE
 * their runs, so the "user is thinking" pause is always a BETWEEN-RUNS
 * window. Compaction therefore never touches a live run:
 *
 *   - SETTLE KICK — a turn settles (onFinish, after persist) and the
 *     projected context is over threshold: the summary starts NOW, in
 *     the background, while the learner reads/answers — usually done
 *     long before the next input arrives.
 *   - TURN-START GATE — every turn (client POST or wake) awaits any
 *     in-flight compaction for its chat BEFORE appends or beginTurn;
 *     if the record is STILL over threshold (cold sessions, kicks that
 *     lost their engine), compaction runs synchronously inside the
 *     request. Structurally gated: nothing model-facing for the chat
 *     interleaves with a running compaction (owner ruling — minimal
 *     surface for anything to go wrong).
 *   - OVERFLOW RECOVERY — a run that dies on context length needs no
 *     special path: the next turn's gate compacts and the fresh run
 *     starts small.
 *
 * The summary is written by the session's OWN conversation model (owner
 * ruling) via the zero-tool one-shot sub-agent seam; its usage lands in
 * the chat's append-only turns log (the money channel) keyed by the
 * marker's id.
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Usage } from "@earendil-works/pi-ai";
import {
	activeCompactionOf,
	activeProblemOccurrenceOf,
	buildCompactionPrompt,
	compactionCutIndex,
	COMPACTION_RESERVE_TOKENS,
	DEFAULT_COMPACTION_THRESHOLD_TOKENS,
	estimateContextTokens,
	estimateTokens,
	newCompactionMarker,
	nativeInputCause,
	planTreeToText,
	pluginQuestionCallsOf,
	questionCallsOf,
	serializeForSummary,
	toLlmMessages,
	type CompactionDetails,
	type ChatRecord,
	type LhMessage,
	type LhMarkerMessage,
} from "../core/index.ts";
import { emit } from "../core/events.ts";
import type { ChatStore } from "../core/ports.ts";
import type { PiEngine } from "../agent/models.ts";
import {
	ANTIGRAVITY_MAX_PROMPT_BYTES,
	antigravityPromptBytes,
	assertAntigravityPromptFits,
} from "../agent/antigravity/prompt-budget.ts";
import { toAntigravityPromptBlocks } from "../agent/antigravity/transcript.ts";
import { runSubagent } from "../agent/subagents/pi-run.ts";
import { sideContextWindow } from "./side-context-budget.ts";
import { isTurnRunning } from "./turn-liveness.ts";

/** The summarizer's system prompt — server-owned operational framing,
 *  not model-facing doctrine (buildCompactionPrompt carries the shape). */
const SUMMARIZER_SYSTEM_PROMPT =
	"You are the session-compaction summarizer for a tutoring agent. You receive the transcript span to summarize and write exactly the summary the instructions demand — nothing else, no preamble, no meta-commentary.";

/** The one-shot summary call: zero tools, one turn, text out. The engine
 *  is the chat's own conversation engine (owner ruling: the session's
 *  model writes its own summary). Injectable for tests. */
export type Summarizer = (prompt: string, engine: PiEngine) => Promise<{ summary: string; usage: Usage }>;

/** The production summarizer over the sub-agent seam. */
async function subagentSummarizer(prompt: string, engine: PiEngine): Promise<{ summary: string; usage: Usage }> {
	let usage: Usage = {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	const { text, newMessages } = await runSubagent([], {
		// The engine override is always present (the chat's own conversation
		// engine — owner ruling), so the role label never resolves an
		// engine; "researcher" is the least-wrong existing ModelRole label
		// for a one-shot text job (the cast documents the dead path).
		role: "researcher" as never,
		prompt,
		engine,
		systemPrompt: SUMMARIZER_SYSTEM_PROMPT,
		// Operational work for the foreground conversation, not a worker task.
		bypassWorkerRequestAdmission: true,
		onUsage: (u) => {
			usage = u;
		},
	});
	// A provider-declared incomplete response is not a usable checkpoint,
	// even when it contains nonempty text. Match Pi's compaction failure
	// semantics: leave the existing history and prior summary untouched.
	if (newMessages.some((message) => message.role === "assistant" && message.stopReason === "length")) {
		throw new Error("Compaction summary hit the output limit and is incomplete");
	}
	return { summary: text, usage };
}

/** Everything the service needs from its host (chat-handler wires the
 *  production versions; tests inject). */
export interface CompactionDeps {
	/** Eligibility for new runs. Manual compaction rechecks before writing. */
	canStart?: () => boolean;
	chatStore: ChatStore;
	/** The chat's conversation engine — also the summarizer's. */
	engine: PiEngine;
	/** provider:id of the engine (usage + marker provenance). */
	modelId: string;
	/** The session kind (summarizer wording: tutor vs practice). */
	kind: "teach" | "practice" | "probe";
	/** The effective trigger threshold, RESOLVED by the caller:
	 *  min(settings threshold, contextWindow − reserve) — the owner's
	 *  effective-trigger ruling. The catalog window lookup is the
	 *  caller's (chat-handler has the model id at hand). */
	thresholdTokens: number;
	/** Opt-in reasoning accounting; absent/false uses the original heuristic. */
	includeReasoning?: boolean;
	/** The composed system prompt's token estimate (chars/4) — the
	 *  projection the provider actually receives starts with it. */
	systemPromptTokens: number;
	/** Trigger against a prospective request without recording/summarizing
	 * its new cargo. The cut and summary still use only saved history. */
	projectMessages?: (record: ChatRecord) => readonly LhMessage[];
	/** Bytes that would actually be sent by the Antigravity conversation route. */
	antigravityContinuationBytes?: (messages: readonly LhMessage[]) => number;
	/** Injectable summarizer (tests); default = the sub-agent one-shot. */
	summarize?: Summarizer;
}

// ─── the registry (module-global on globalThis, jobs.ts's pattern) ─────────

interface CompactionState {
	inFlight: Map<string, Promise<CompactionResult>>;
}
const g = globalThis as typeof globalThis & { __lhCompaction?: CompactionState };
function state(): CompactionState {
	return (g.__lhCompaction ??= { inFlight: new Map() });
}

/** Is a compaction running for this chat? (The client status event's
 *  server-side twin — tests and the SSE emitter read it.) */
export function compactionInFlight(chatId: string): boolean {
	return state().inFlight.has(chatId);
}

/** Await any in-flight compaction for the chat — the structural gate
 *  every model interaction for the chat passes through. */
export async function awaitCompaction(chatId: string): Promise<void> {
	const running = state().inFlight.get(chatId);
	if (running) await running;
}

/** Both Auto and manual thresholds leave room for the next response. */
export function effectiveThresholdTokens(settingTokens: number | undefined, contextWindowTokens: number | undefined): number {
	if (contextWindowTokens === undefined || !Number.isSafeInteger(contextWindowTokens) || contextWindowTokens <= 0) {
		return settingTokens ?? DEFAULT_COMPACTION_THRESHOLD_TOKENS;
	}
	const threshold = settingTokens ?? Math.floor(contextWindowTokens * 0.9);
	return Math.max(1, Math.min(threshold, contextWindowTokens - COMPACTION_RESERVE_TOKENS));
}

/** Auto uses the actual model's catalog value or its matching CLI report. */
export function compactionThresholdForModel(
	settingTokens: number | undefined,
	model: Pick<PiEngine["model"], "provider" | "id">,
	messages: readonly LhMessage[],
	catalogWindow: number | undefined,
): number {
	const window = settingTokens === undefined ? sideContextWindow(messages, model, catalogWindow, false) : catalogWindow;
	const threshold = effectiveThresholdTokens(settingTokens, window);
	// Neon can compact its native ACP history before it reaches the advertised
	// model window. Give the app time to save its own learning summary first.
	return model.provider === "antigravity" && model.id === "gemini-4-neon"
		? Math.min(threshold, 512_000 - COMPACTION_RESERVE_TOKENS)
		: threshold;
}

// ─── the estimate over the ACTIVE projection ────────────────────────────────

/** The projected context estimate: what the next LLM call would carry.
 *  THE TRIGGER LAW (pi's, verified 2026-10-05): anchor on the last
 *  assistant message's provider-reported usage — it already counted
 *  the system prompt, tool declarations, and the provider's own
 *  tokenizer — and chars/4-estimate ONLY messages appended after it.
 *  estimateContextTokens refuses anchors that predate a compaction
 *  marker (that usage described context the next request will NOT
 *  carry), so the fallback path runs the plain heuristic over the
 *  CUT-HONORED projection (never the dropped span) plus the additive
 *  prompt term the anchor would have covered. Supplying a model opts into
 *  reasoning-aware estimates; the service supplies it only when enabled. */
export function projectedContextTokens(messages: readonly LhMessage[], systemPromptTokens: number, model?: PiEngine["model"]): number {
	const est = estimateContextTokens(messages, model);
	if (est.lastUsageIndex !== null) return est.tokens;
	return estimateTokens(toLlmMessages(messages as readonly AgentMessage[]) as unknown as readonly LhMessage[], model) + systemPromptTokens;
}

// ─── the compaction run ─────────────────────────────────────────────────────

const ANTIGRAVITY_MAX_SUMMARY_BYTES = 32_000;

function isAntigravity(deps: CompactionDeps): boolean {
	return deps.modelId.startsWith("antigravity:");
}

function antigravityContextBytes(messages: readonly LhMessage[]): number {
	return antigravityPromptBytes(toAntigravityPromptBlocks(toLlmMessages(messages)));
}

function needsCompaction(deps: CompactionDeps, messages: readonly LhMessage[], tokens: number): boolean {
	if (tokens > deps.thresholdTokens) return true;
	if (!isAntigravity(deps)) return false;
	const replayBytes = antigravityContextBytes(messages);
	return replayBytes > ANTIGRAVITY_MAX_PROMPT_BYTES &&
		(deps.antigravityContinuationBytes?.(messages) ?? replayBytes) > ANTIGRAVITY_MAX_PROMPT_BYTES;
}

function withCompactionMarker(messages: LhMessage[], marker: LhMarkerMessage, end: number): LhMessage[] {
	return [...messages.slice(0, end), marker, ...messages.slice(end)];
}

/** Preserve the latest learner input and the calls needed for an open task. */
function latestInputStart(messages: readonly LhMessage[], preserveProblem = false): number {
	const learner = messages.findLastIndex((message, index) => nativeInputCause(message, messages.slice(0, index)) === "learner");
	const input = messages[learner];
	if (!input) return 0;
	const pendingIds = new Set([
		...questionCallsOf(messages).map((question) => question.messageId),
		...pluginQuestionCallsOf(messages).filter((call) => call.status === "answerable" || call.status === "unreadable")
			.map((call) => call.occurrence.messageId),
	]);
	if (preserveProblem) {
		const problem = activeProblemOccurrenceOf(messages);
		if (problem) pendingIds.add(problem.messageId);
	}
	const earliest = messages.findIndex((message, index) => pendingIds.has(message.id) ||
		(input.role === "toolResult" && index < learner && message.role === "assistant" &&
			message.content.some((block) => block.type === "toolCall" && block.id === input.toolCallId)));
	return earliest < 0 ? learner : Math.min(learner, earliest);
}

function antigravitySummaryInput(message: LhMessage): LhMessage {
	// Historical images remain in the stored transcript. Represent them in
	// the text-only summary, which never needs their base64 encoding.
	if (message.role === "user" && typeof message.content !== "string") {
		return { ...message, content: message.content.map((block) =>
			block.type === "text" ? block.text : "[Image attachment]").join("\n") };
	}
	if (message.role === "toolResult") {
		return { ...message, content: message.content.map((block) =>
			block.type === "text" ? block : { type: "text", text: "[Image attachment]" }) };
	}
	return message;
}

async function summarizeAntigravity(
	spanText: string,
	buildPrompt: (span: string) => string,
	summarize: (prompt: string) => ReturnType<Summarizer>,
	maxSummaryBytes: number,
): Promise<string> {
	const source = Buffer.from(spanText, "utf8");
	const instruction = `Merge this transcript section with the prior summary when present. Keep the cumulative summary within ${maxSummaryBytes} UTF-8 bytes.`;
	let summary = "";
	let start = 0;
	do {
		const prefix = summary ? `${instruction}\n\n[PRIOR SUMMARY]\n${summary}\n\n[NEXT TRANSCRIPT SECTION]\n` : `${instruction}\n\n`;
		const promptStart = buildPrompt(prefix);
		const capacity = ANTIGRAVITY_MAX_PROMPT_BYTES - antigravityPromptBytes([{ type: "text", text: promptStart }]);
		let end = Math.min(start + capacity, source.length);
		// UTF-8 continuation bytes cannot start the next section.
		while (end > start && end < source.length && (source[end]! & 0xc0) === 0x80) end--;
		if (capacity < 0 || (start < source.length && end <= start)) {
			throw new Error("The Antigravity compaction prompt leaves no room for transcript text.");
		}
		const prompt = promptStart + source.toString("utf8", start, end);
		assertAntigravityPromptFits([{ type: "text", text: prompt }]);
		summary = (await summarize(prompt)).summary.trim();
		const summaryBytes = Buffer.byteLength(summary, "utf8");
		if (summaryBytes > maxSummaryBytes) {
			const revision = buildPrompt(
				`Revise the draft summary below. It is ${summaryBytes} UTF-8 bytes and must fit within ${maxSummaryBytes} UTF-8 bytes. Preserve every required section and reproduce the plan tree verbatim. Use concise wording and remove repetition while preserving learning evidence, exact identifiers, and pending work.\n\n[DRAFT SUMMARY]\n${summary}`,
			);
			assertAntigravityPromptFits([{ type: "text", text: revision }]);
			summary = (await summarize(revision)).summary.trim();
		}
		if (!summary || Buffer.byteLength(summary, "utf8") > maxSummaryBytes) {
			throw new Error("Antigravity returned an empty or oversized compaction summary.");
		}
		start = end;
	} while (start < source.length);
	return summary;
}

type CompactionResult = "compacted" | "insufficient-history" | "busy" | "not-found" | "failed";

/** Run one compaction with the registry mutex held by the caller. */
async function compact(deps: CompactionDeps, chatId: string, manual: boolean): Promise<CompactionResult> {
	// The actual start seam, shared by preflight, background, and manual
	// callers. An earlier request check is insufficient: a competing answer
	// may claim ownership while ensureCompacted awaits the structural gate.
	// There is no await between this check and starting the summary; an
	// already-running compaction is still awaited by every preflight.
	const record = deps.chatStore.getChat(chatId);
	if (!record) return "not-found";
	if (deps.canStart?.() === false || isTurnRunning(chatId)) return "busy";
	const messages = record.messages;
	const model = deps.includeReasoning ? deps.engine.model : undefined;
	const projected = deps.projectMessages?.(record) ?? messages;
	const tokensBefore = projectedContextTokens(projected, deps.systemPromptTokens, model);
	if (!manual && !needsCompaction(deps, projected, tokensBefore)) return "insufficient-history";

	const antigravity = isAntigravity(deps);
	let cut = compactionCutIndex(messages, undefined, model);

	// The previous compaction's kept boundary (chained compactions
	// summarize the old summary + what rode after it).
	const previous = activeCompactionOf(messages);
	const prevKept = previous ? messages.findIndex((m) => m.id === previous.details.firstKeptMessageId) : -1;
	const details = (index: number): CompactionDetails => ({
		firstKeptMessageId: messages[index]!.id,
		tokensBefore,
		model: deps.modelId,
		at: new Date().toISOString(),
	});
	const projectMarker = (current: ChatRecord, marker: LhMarkerMessage) => {
		const updated = { ...current, messages: withCompactionMarker(current.messages, marker, messages.length) };
		return deps.projectMessages?.(updated) ?? updated.messages;
	};
	let maxSummaryBytes = ANTIGRAVITY_MAX_SUMMARY_BYTES;
	const latest = antigravity || (manual && cut > 0) ? latestInputStart(messages, manual) : null;
	if (latest !== null) cut = Math.min(cut, latest);
	if (antigravity) {
		const summaryBudget = (index: number) => {
			if (index <= Math.max(0, prevKept)) return 0;
			const projectedTail = projectMarker(record, newCompactionMarker("", details(index)));
			return Math.min(ANTIGRAVITY_MAX_SUMMARY_BYTES,
				ANTIGRAVITY_MAX_PROMPT_BYTES - antigravityContextBytes(projectedTail));
		};
		maxSummaryBytes = summaryBudget(cut);
		if (maxSummaryBytes <= 0 && latest !== null && latest > cut) {
			// Only narrow the retained tail to an intact interaction boundary.
			cut = latest;
			maxSummaryBytes = summaryBudget(cut);
		}
		if (maxSummaryBytes <= 0) return "insufficient-history";
	}
	if (cut <= 0 || cut >= messages.length) return "insufficient-history";
	// ANTI-CHURN GUARD: when the cut cannot advance past the previous
	// kept boundary, the span is empty (or repeats it) — the kept tail
	// alone carries the projection and re-summarizing the same span
	// cannot shrink it. Reachable only when the threshold sits below
	// kept-tail + summary (a hand-edited record below the settings
	// floor); skipping keeps the loop honest instead of churning.
	if (previous && prevKept !== -1 && cut <= prevKept) {
		if (!manual) console.info(
			`[chat ${chatId}] compaction skipped — the kept tail alone exceeds the threshold (raise it or shrink the tail)`,
		);
		return "insufficient-history";
	}

	// The span: from the PREVIOUS kept boundary through the cut.
	let spanStart = 0;
	let priorSummary: string | null = null;
	if (previous && prevKept > 0) {
		spanStart = prevKept;
		priorSummary = previous.content;
	}
	const span = messages.slice(spanStart, cut);
	// The separately supplied prior summary replaces all summary markers
	// in this span. Without a resolved prior boundary, retain the existing
	// legacy fallback rather than silently discarding summary-only context.
	const summaryMessages = priorSummary
		? span.filter((m) => m.role !== "custom" || m.customType !== "compaction")
		: span;

	emit("compaction-changed", { chatId, running: true });
	try {
		const spanText = serializeForSummary(antigravity ? summaryMessages.map(antigravitySummaryInput) : summaryMessages);
		const fullSpan = priorSummary ? `[SYSTEM NOTE — prior compaction summary, still authoritative where not superseded]\n${priorSummary}\n\n${spanText}` : spanText;
		const planTreeText = planTreeToText(record.tree, messages);
		const buildPrompt = (text: string) => buildCompactionPrompt({
			spanText: text,
			planTreeText,
			kind: deps.kind,
		});
		const summarize = deps.summarize ?? subagentSummarizer;
		const usages: Usage[] = [];
		const summarizeChunk = async (prompt: string) => {
			const result = await summarize(prompt, deps.engine);
			usages.push(result.usage);
			return result;
		};
		const trimmed = antigravity
			? await summarizeAntigravity(fullSpan, buildPrompt, summarizeChunk, maxSummaryBytes)
			: (await summarizeChunk(buildPrompt(fullSpan))).summary.trim();
		if (!trimmed) return "failed";

		const markerDetails = details(cut);
		const marker = newCompactionMarker(trimmed, markerDetails);
		// Re-read: the learner may skip or toggle while the summary runs.
		// The marker goes where the summarized chat ended, so the result
		// matches compacting first and acting after (#518).
		const current = deps.chatStore.getChat(chatId);
		if (!current) return "not-found";
		if (manual && (isTurnRunning(chatId) || deps.canStart?.() === false ||
			current.createdAt !== record.createdAt || current.kind !== record.kind ||
			messages.some((message, index) => current.messages[index]?.id !== message.id))) return "busy";
		if (antigravity && antigravityContextBytes(projectMarker(current, marker)) > ANTIGRAVITY_MAX_PROMPT_BYTES) {
			throw new Error("The compacted Antigravity request still exceeds its byte budget.");
		}
		// The money channel: the summary is a real model call on the
		// session's own engine — its usage keys to the marker (provenance:
		// the transcript shows the compaction divider at the marker).
		deps.chatStore.saveMessages(chatId, withCompactionMarker(current.messages, marker, messages.length), {
			id: crypto.randomUUID(),
			messageId: marker.id,
			at: markerDetails.at,
			model: deps.modelId,
			steps: usages.map((usage) => ({
				inputTokens: usage.input,
				outputTokens: usage.output,
				cacheReadTokens: usage.cacheRead,
				cacheWriteTokens: usage.cacheWrite,
				cacheWrite1hTokens: usage.cacheWrite1h ?? 0,
				reasoningTokens: usage.reasoning ?? 0,
			})),
		});
		// Notify-then-fetch: the record gained the marker (the client's
		// dividers appear) and the status event ends the send gate.
		emit("record-changed", { chatId });
		return "compacted";
	} catch (err) {
		// A failed compaction leaves the record untouched — the next
		// turn-start gate retries (the same self-healing law as the
		// extraction trigger).
		console.error(`[chat ${chatId}] compaction failed:`, err);
		return "failed";
	} finally {
		state().inFlight.delete(chatId);
		emit("compaction-changed", { chatId, running: false });
	}
}

/** Record ownership before the summarizer or any status listener runs. */
function startCompaction(deps: CompactionDeps, chatId: string, waitForSync?: () => Promise<void>): Promise<CompactionResult> {
	const inFlight = state().inFlight;
	const run = Promise.resolve().then(async () => {
		// A cycle that started earlier may already have sampled its holds.
		// Later cycles see this claim, so drain just the existing one.
		if (waitForSync) await waitForSync();
		return compact(deps, chatId, waitForSync !== undefined);
	}).finally(() => {
		if (inFlight.get(chatId) === run) inFlight.delete(chatId);
	});
	inFlight.set(chatId, run);
	return run;
}

export async function compactManually(deps: CompactionDeps, chatId: string, waitForSync: () => Promise<void>): Promise<CompactionResult> {
	if (compactionInFlight(chatId) || isTurnRunning(chatId) || deps.canStart?.() === false) return "busy";
	return startCompaction(deps, chatId, waitForSync);
}

/**
 * The gate + trigger in one: await any in-flight compaction, then — if
 * the record is STILL over threshold — run one synchronously (the
 * caller's request waits; the owner's structural-gate ruling). Idempotent
 * under concurrency through the registry mutex.
 */
export async function ensureCompacted(deps: CompactionDeps, chatId: string): Promise<void> {
	// Skipped under tests, the extraction-trigger precedent: scripted
	// chats are fixtures — the service itself is tested directly with an
	// injected summarizer.
	if (process.env.NODE_ENV === "test" && !deps.summarize) return;
	await awaitCompaction(chatId);
	// Another fresh preflight may have started a summary after our initial
	// structural check. Join it BEFORE any eligibility/threshold early exit:
	// those checks govern new runs, never permission to bypass a live one.
	const concurrent = state().inFlight.get(chatId);
	if (concurrent) {
		await concurrent;
		return;
	}
	if (deps.canStart?.() === false) return;
	const record = deps.chatStore.getChat(chatId);
	if (!record) return;
	const model = deps.includeReasoning ? deps.engine.model : undefined;
	const projected = deps.projectMessages?.(record) ?? record.messages;
	if (!needsCompaction(deps, projected, projectedContextTokens(projected, deps.systemPromptTokens, model))) return;
	const admitted = state().inFlight.get(chatId);
	if (admitted) {
		await admitted;
		return;
	}
	await startCompaction(deps, chatId);
}

/**
 * The settle kick (fire-and-forget): the turn settled, the learner is
 * about to read/answer — if the projection is over threshold, the
 * summary starts NOW and finishes inside the pause. Wired at
 * chat-handler's onFinish tail; engineless or over-threshold-nothing
 * are silent no-ops. The next turn's ensureCompacted gate picks up
 * whatever this leaves running.
 */
export function kickCompaction(buildDeps: () => CompactionDeps | null, chatId: string): void {
	if (state().inFlight.has(chatId)) return;
	const deps = buildDeps();
	if (!deps || deps.canStart?.() === false) return;
	const record = deps.chatStore.getChat(chatId);
	if (!record) return;
	const tokens = projectedContextTokens(record.messages, deps.systemPromptTokens, deps.includeReasoning ? deps.engine.model : undefined);
	if (!needsCompaction(deps, record.messages, tokens)) return;
	void startCompaction(deps, chatId).catch((error) => console.error(`[chat ${chatId}] compaction failed:`, error));
}
