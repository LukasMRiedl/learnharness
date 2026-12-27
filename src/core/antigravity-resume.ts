import type { SavedChatRecord, SideChatThread } from "./contracts/chat.ts";
import type { PluginAgentRecord } from "./plugin-agents.ts";

/** Local-only reference to a native AGY session. The fingerprint covers the
 * exact synchronized model projection and config, not a transcript copy.
 * This cache is never part of the public chat/plugin/export record. */
export interface AntigravityResumeReference {
	sessionId: string;
	messageCount: number;
	fingerprint: string;
	detachedLessonQuestion?: DetachedLessonQuestion;
}

interface DetachedLessonQuestion {
	messageId: string;
	callId: string;
	tool: "quiz" | "explain";
	messageDigest: string;
}

function isDetachedLessonQuestion(value: unknown): value is DetachedLessonQuestion {
	if (!value || typeof value !== "object") return false;
	const q = value as Partial<DetachedLessonQuestion>;
	const id = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(v);
	return id(q.messageId) && id(q.callId) && (q.tool === "quiz" || q.tool === "explain") &&
		typeof q.messageDigest === "string" && /^[a-f0-9]{64}$/.test(q.messageDigest);
}

export interface StoredChatRecord extends SavedChatRecord {
	antigravityResume?: AntigravityResumeReference;
}

export interface StoredPluginAgentRecord extends PluginAgentRecord {
	antigravityResume?: AntigravityResumeReference;
}

export interface StoredSideChatThread extends SideChatThread {
	antigravityResume?: AntigravityResumeReference;
}

export function sameAntigravityResume(a: AntigravityResumeReference | undefined, b: AntigravityResumeReference | undefined): boolean {
	return a === undefined ? b === undefined : !!b && a.sessionId === b.sessionId && a.fingerprint === b.fingerprint && a.messageCount === b.messageCount &&
		(a.detachedLessonQuestion === undefined ? b.detachedLessonQuestion === undefined :
			a.detachedLessonQuestion.messageId === b.detachedLessonQuestion?.messageId &&
			a.detachedLessonQuestion.callId === b.detachedLessonQuestion?.callId &&
			a.detachedLessonQuestion.tool === b.detachedLessonQuestion?.tool &&
			a.detachedLessonQuestion.messageDigest === b.detachedLessonQuestion?.messageDigest);
}

/** Malformed or stale references are ignored; they do not invalidate learning
 * records or authorize a native load. Validation of the projection itself
 * belongs to the runtime, which also knows the selected model and tools. */
export function validAntigravityResume(value: unknown, messageCount: number): value is AntigravityResumeReference {
	if (!value || typeof value !== "object") return false;
	const ref = value as Partial<AntigravityResumeReference>;
	return typeof ref.sessionId === "string" && ref.sessionId.length > 0 && ref.sessionId.length <= 1024 &&
		!/[\u0000-\u001f\u007f]/.test(ref.sessionId) &&
		typeof ref.messageCount === "number" && Number.isSafeInteger(ref.messageCount) && ref.messageCount > 0 && ref.messageCount <= messageCount &&
		typeof ref.fingerprint === "string" && /^(?:v[34]:[a-f0-9]{64}:[a-f0-9]{64}:)?[a-f0-9]{64}$/.test(ref.fingerprint) &&
		(ref.detachedLessonQuestion === undefined || (ref.messageCount < messageCount && isDetachedLessonQuestion(ref.detachedLessonQuestion)));
}
