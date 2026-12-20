import type { AgentMessage, AgentTurnContext } from "@earendil-works/pi-agent-core";
import { createAssistantMessageEventStream, type AssistantMessage, type StreamFunction, type TranscriptContext } from "@earendil-works/pi-ai";
import { getCurrentTools } from "@earendil-works/pi-ai/utils/transcript";
import { Value } from "typebox/value";
import { quizInputObject, explainInputObject } from "../core/question-core.ts";
import { isSideQuestionMarker, SEND_TO_USER_TOOL, sendToUserText } from "../core/native-messages.ts";
import { parseQuestionInput } from "../core/tool-parts.ts";
import { markUnadmittedUsage } from "./subscription-request-cycle.ts";
import { questionLacksDeliveredProse } from "./narration-guard.ts";
import type { ApiLessonFollowUp } from "./lesson-follow-up-api.ts";
import { claudeLessonReceipt, type ClaudeLessonTerminal } from "./claude-code/stream.ts";
import { claudeLessonRoute } from "./claude-code/api-lesson-route.ts";

export interface LessonAnswer {
	id: string;
	newer: AbortSignal;
	allowed: () => boolean;
	deadlineMs?: number;
}

// Identity only: a declined optional response must not become transcript data.
const silent = new WeakSet<object>();
export function silentFollowUp(m: { role: string; content?: unknown }): boolean {
	return m.role === "assistant" && Array.isArray(m.content) && silent.has(m.content);
}

/** One chance after the initial response to a real teaching answer. No extra
 * request to classify the prose: the same call either asks the next native
 * question or quietly declines. Never put the decision cue into history. */
export function lessonFollowUp(answer: LessonAnswer, name: "quiz" | "explain", nodeExists: (id: string) => boolean, queued: () => boolean, api?: ApiLessonFollowUp, deliveredProse?: (message: AssistantMessage) => boolean, nativeClaude = false) {
	let first = true, answering = false, active = false, closingDelivery = false;
	let pending: AssistantMessage | undefined;
	let deliveryReceipt: AgentMessage | undefined;
	let delivered: { ack: AgentMessage; receipt: ClaudeLessonTerminal } | undefined;
	let nativeReceipt: ClaudeLessonTerminal | undefined;
	const eligible = () => {
		try { return !answer.newer.aborted && !queued() && answer.allowed() && (api?.allowed() ?? true) && (!nativeClaude || !!claudeLessonRoute() &&
			(!nativeReceipt || claudeLessonRoute()?.fingerprint === nativeReceipt.fingerprint)); }
		catch { return false; }
	};
	function prepare(messages: AgentMessage[]) {
		const last = messages.findLast(m => !isSideQuestionMarker(m));
		answering = (first && (last as { id?: string })?.id === answer.id ||
			nativeClaude && !!delivered && last === delivered.ack) && eligible();
		if (!answering) delivered = undefined;
		first = false;
		closingDelivery = !!deliveryReceipt && last === deliveryReceipt && eligible();
		deliveryReceipt = undefined;
		// A steer or other input at the boundary owns a normal request, never
		// the hidden decision prompt or the restricted question tool set.
		active = !!pending && last === pending;
		pending = undefined;
		if (!active) nativeReceipt = undefined;
		return active;
	}
	function finish(message: AssistantMessage, signal?: AbortSignal, results: AgentTurnContext["toolResults"] = []) {
		const calls = message.content.filter(c => c.type === "toolCall");
		const hasCalls = calls.length > 0;
		const previous = delivered;
		delivered = undefined;
		const stamp = nativeClaude ? claudeLessonReceipt(message) : undefined;
		if (nativeClaude && answering && !signal?.aborted && calls.length === 1 && calls[0]?.name === SEND_TO_USER_TOOL && sendToUserText(calls[0])) {
			const call = calls[0];
			const ack = results.find(r => r.role === "toolResult" && "toolCallId" in r &&
				r.toolName === SEND_TO_USER_TOOL && r.toolCallId === call.id && !r.isError);
			if (ack && stamp && !stamp.endTurn && (!previous || sameClaudeOrigin(stamp, previous.receipt))) {
				delivered = { ack, receipt: previous?.receipt ?? stamp };
			}
		}
		if (nativeClaude && answering) {
			// A continuation may have replayed in a NEW process after native
			// auth or context changed. Old feedback cannot authorize that run.
			nativeReceipt = stamp?.endTurn && previous &&
				sameClaudeOrigin(stamp, previous.receipt) ? stamp : undefined;
		}
		const receipt = results[0];
		// "send_to_user" is Claude's documented prose delivery, not a lesson
		// action. Allow its ordinary ACK round to finish before checking for
		// an omission, and only for a complete and uniquely delivered message.
		if (answering && api && deliveredProse?.(message) && !signal?.aborted && eligible() &&
			message.stopReason === "toolUse" && api.normalStop("toolUse") && calls.length === 1 && calls[0]?.name === SEND_TO_USER_TOOL &&
			results.length === 1 && receipt?.role === "toolResult" && "toolCallId" in receipt &&
			receipt.toolCallId === calls[0].id && receipt.toolName === SEND_TO_USER_TOOL && !receipt.isError) {
			deliveryReceipt = receipt;
			return;
		}
		// The receipt authorizes dispatch, not another attempt after a quiet result.
		if ((nativeClaude ? answering && !active && !!nativeReceipt : closingDelivery || (answering && !deliveredProse && message.content.some(c => c.type === "text" && c.text.trim()))) &&
			!signal?.aborted && message.stopReason === "stop" && (api?.normalStop("stop") ?? true) &&
			!hasCalls && eligible()) {
			pending = message;
			return { action: "continue" } as const;
		}
		// Even a late native validation failure cannot start a third attempt.
		if (active && hasCalls) return { action: "end" } as const;
	}
	function accept(m: AssistantMessage) {
		const calls = m.content.filter(c => c.type === "toolCall");
		const call = calls[0];
		if (m.stopReason !== "toolUse" || calls.length !== 1 || call?.name !== name) return false;
		if (typeof call.id !== "string" || !call.id.trim() || m.content.some(c => c.type === "text" && c.text.trim()) ||
			(deliveredProse && questionLacksDeliveredProse(m, name))) return false;
		const args = call.arguments;
		return Value.Check(name === "quiz" ? quizInputObject : explainInputObject, args) &&
			args.question.trim().length > 0 && args.nodeId.trim().length > 0 && nodeExists(args.nodeId) &&
			!!parseQuestionInput(name, args);
	}

	const wrap = (inner: StreamFunction): StreamFunction => (model, context, options) => {
		if (!active) return inner(model, context, (answering || closingDelivery) && api ? api.observe(options) : options);
		const tools = getCurrentTools(context.messages);
		const out = createAssistantMessageEventStream();
		// Hold optional output until the entire response passes the ordinary
		// question contract. Cancellation settles our turn even if the provider
		// ignores AbortSignal; any late response is discarded.
		const timeout = new AbortController();
		const signal = AbortSignal.any([answer.newer, timeout.signal, ...(options?.signal ? [options.signal] : [])]);
		const timer = setTimeout(() => timeout.abort(), answer.deadlineMs ?? 45_000);
		timer.unref?.();
		let settled = false;
		let apiDispatch: (() => boolean) | undefined;
		const settle = (result?: AssistantMessage) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			signal.removeEventListener("abort", cancel);
			try {
				if (result && !signal.aborted && eligible() && (!api || apiDispatch?.()) && accept(result)) {
					out.end(result);
					return;
				}
			} catch { /* malformed model output or a disappearing plan: retain only the original feedback */ }
			const content: AssistantMessage["content"] = [];
			silent.add(content);
			out.end({ role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), content,
				usage: apiDispatch && !apiDispatch() ? zero() : result?.usage ?? zero(), stopReason: options?.signal?.aborted ? "aborted" : "stop" });
		};
		function cancel() { settle(); }
		signal.addEventListener("abort", cancel, { once: true });
		if (signal.aborted || !eligible() || !tools.some(t => t.name === name)) cancel();
		else void (async () => {
			try {
				const cue = { role: "system" as const, timestamp: Date.now(),
					content: [
						"Your feedback is already visible. Did you leave out a graded question that the teaching instructions call for now?",
						"If yes, ask it directly: call " + name + " once with a complete predict or check question and a valid plan node. No extra prose.",
						"If not, reply only NO_QUESTION. Decline for a deliberate pause, repair-only feedback, a wrap-up, a question already awaiting an answer, or any uncertainty.",
					].join(" "),
					toolsRemoved: tools.filter(t => t.name !== name).map(t => ({ name: t.name })) };
				let messages: TranscriptContext["messages"] = [...context.messages, cue];
				if (api || nativeClaude) {
					// Some serializers make additional/deferred tools cumulative.
					// Keep only a fresh declaration, not just a removal notice.
					// Retain the actual historical calls and results unchanged.
					const tool = tools.find(t => t.name === name)!;
					messages = messages.map((entry, index) => entry.role === "system"
						? { ...entry, toolsRemoved: undefined, toolsAdded: index === 0 ? [tool] : undefined }
						: entry);
				}
				const receipt = nativeReceipt;
				if (nativeClaude && (!receipt || !await receipt.closed || settled || signal.aborted || !eligible())) { settle(); return; }
				const scoped = { ...options, signal, ...(nativeClaude && receipt ? { sessionId: undefined,
					claudeLessonCandidate: { fingerprint: receipt.fingerprint, model: receipt.model } } : {}) };
				const request = api?.optional(scoped, name, eligible);
				apiDispatch = request?.dispatched;
				const probeModel = api && model.api === "anthropic-messages"
					? { ...model, compat: { ...model.compat, supportsMessageThreads: false,
						supportsMidConvoToolChanges: false, allowedFallbackModels: undefined } }
					: model;
				const source = inner(probeModel, { ...context, messages }, request?.options ?? scoped);
				for await (const event of source) {
					if (settled || event.type === "done" || event.type === "error") break;
				}
				if (!settled) settle(await source.result());
			} catch { settle(); }
		})();
		return out;
	};
	return { prepare, finish, wrap, pending: () => pending !== undefined };
}

function sameClaudeOrigin(left: ClaudeLessonTerminal, right: ClaudeLessonTerminal): boolean {
	return left.closed === right.closed && left.model === right.model && left.fingerprint === right.fingerprint;
}
function zero() {
	const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
	markUnadmittedUsage(usage);
	return usage;
}
