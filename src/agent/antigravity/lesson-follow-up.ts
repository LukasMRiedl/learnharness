import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentTool, ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Api, Model, ToolCall } from "@earendil-works/pi-ai";
import packageMetadata from "../../../package.json" with { type: "json" };
import { externalCliEnv } from "../../core/auth-env.ts";
import type { AntigravityResumeReference } from "../../core/antigravity-resume.ts";
import type { LhMessage } from "../../core/native-messages.ts";
import { ACP_ARGS, acpUsage, createAssistantSnapshot, isLearnHarnessPermissionRequest, type RunAcpBinary } from "./acp-agent.ts";
import { AcpClient, type AcpPromptResult } from "./acp-client.ts";
import { assertAntigravityRuntime } from "./installation.ts";
import { ACP_MCP_SERVER_NAME, createDirectMcpServer, type DirectMcpServer } from "./mcp-server.ts";
import { selectAntigravityModel } from "./model-selection.ts";

const AGENT_NAME = "lh-optional-lesson-question";
const DEADLINE_MS = 15_000;

// A fake ACP runner must be installed by an isolated test. Neither production
// settings nor an environment flag can start the installed AGY binary here.
// Future live admission needs an exact tool boundary (1.5.30 still adds
// resource/plan tools), a model dispatch bound and exact fork cleanup.
let fixtureRunAcp: RunAcpBinary | undefined;

export function installAntigravityLessonFollowUpFixture(runAcp: RunAcpBinary): () => void {
	if (process.env.NODE_ENV !== "test" || fixtureRunAcp) throw new Error("Antigravity lesson fixture is unavailable");
	fixtureRunAcp = runAcp;
	return () => { if (fixtureRunAcp === runAcp) fixtureRunAcp = undefined; };
}

export function antigravityLessonFollowUpTestEnabled(): boolean {
	return process.env.NODE_ENV === "test" && fixtureRunAcp !== undefined;
}

interface FollowUpInput {
	parent: AntigravityResumeReference;
	model: Model<Api>;
	effort: ThinkingLevel;
	tool: AgentTool;
	newer: AbortSignal;
	stop: AbortSignal;
	allowed: () => boolean;
}

const lease = globalThis as typeof globalThis & { __lhNativeOptionalLessonActive?: boolean };
function capability(value: unknown): boolean {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Optional native fork, never a continuation of or substitute for the
 * canonical session. The only output eligible for publication is one
 * confirmed application-owned quiz/explain MCP call. */
export async function antigravityLessonFollowUp(input: FollowUpInput): Promise<LhMessage | undefined> {
	const runAcp = fixtureRunAcp;
	if (!runAcp || lease.__lhNativeOptionalLessonActive || !antigravityLessonFollowUpTestEnabled() || !input.allowed() || !["quiz", "explain"].includes(input.tool.name)) return;
	const signal = AbortSignal.any([input.newer, input.stop, AbortSignal.timeout(DEADLINE_MS)]);
	if (signal.aborted) return;
	lease.__lhNativeOptionalLessonActive = true;
	const tools = [input.tool];
	let client: AcpClient | undefined;
	let mcp: DirectMcpServer | undefined;
	let cwd: string | undefined;
	let sessionId: string | undefined;
	let dispatched = false, failed = false, confirmed = false, sawText = false, closing = false;
	let call: ToolCall | undefined;
	let result: AcpPromptResult | undefined;
	const cancel = () => {
		try {
			if (dispatched && sessionId) client?.notify("session/cancel", { sessionId });
		} catch { failed = true; }
	};
	const eligible = () => !signal.aborted && !failed && input.allowed();
	try {
		cwd = await mkdtemp(join(tmpdir(), "lh-agy-optional-lesson-"));
		const agents = join(cwd, ".agents", "agents");
		await mkdir(agents, { recursive: true, mode: 0o700 });
		await writeFile(join(agents, AGENT_NAME + ".md"), [
			"---", "name: " + AGENT_NAME, "description: Optional native LearnHarness lesson question",
			"mainAgent: true", "subagent: false", "tools: []", "excludeDefaultComponents: true",
			"inheritMcp: false", "inheritCustomizations: false", "commandExecutionPolicy: 'off'", "---",
			"Decide whether the completed lesson feedback is missing a graded check that belongs now.",
			"Do not use files, commands, network, tasks, auxiliary tools, or any MCP tool except the registered lesson tool.",
		].join("\n"), { flag: "wx", mode: 0o600 });
		mcp = await createDirectMcpServer(tools);
		if (!eligible()) return;
		const child = runAcp([...ACP_ARGS, "--disable-telemetry", "--agent=" + AGENT_NAME], { cwd, env: externalCliEnv() });
		if (!child) return;
		client = new AcpClient(child);
		const caps = await client.request<{
			agentInfo?: { version?: string };
			agentCapabilities?: { mcpCapabilities?: { http?: boolean }; sessionCapabilities?: { fork?: object; close?: object } };
		}>("initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: packageMetadata.name, version: packageMetadata.version } }, { signal });
		assertAntigravityRuntime(caps);
		if (caps.agentInfo?.version !== "1.5.30" || caps.agentCapabilities?.mcpCapabilities?.http !== true ||
			!capability(caps.agentCapabilities?.sessionCapabilities?.fork) || !capability(caps.agentCapabilities?.sessionCapabilities?.close) || !eligible()) return;
		const fork = await client.request<{ sessionId?: string }>("session/fork", {
			sessionId: input.parent.sessionId, cwd, mcpServers: [mcp.mcpServer],
			_meta: { antigravity: { eagerMcpServers: [ACP_MCP_SERVER_NAME] } },
		}, { signal });
		if (typeof fork?.sessionId !== "string" || !fork.sessionId || fork.sessionId === input.parent.sessionId ||
			fork.sessionId.length > 1024 || /[\u0000-\u001f\u007f]/.test(fork.sessionId)) return;
		sessionId = fork.sessionId;
		await selectAntigravityModel(client, fork, input.model.id, input.effort, { signal });
		await mcp.waitForToolList(signal);
		if (!eligible()) return;
		client.setPermissionHandler(params => {
			if (dispatched && eligible() && params.sessionId === sessionId && isLearnHarnessPermissionRequest(params, tools)) return true;
			if (dispatched) { failed = true; cancel(); }
			return false;
		});
		client.onUpdate((update, id) => {
			if (!dispatched || id !== sessionId) return;
			if (closing) {
				if (update.sessionUpdate === "agent_message_chunk" || update.sessionUpdate === "tool_call") failed = true;
				return;
			}
			if (update.sessionUpdate === "tool_call" &&
				(update.name !== "mcp_" + ACP_MCP_SERVER_NAME + "_" + input.tool.name || update.status === "failed")) {
				failed = true; cancel(); return;
			}
			if (update.sessionUpdate === "agent_message_chunk") {
				const content = update.content as { text?: unknown } | undefined;
				if (typeof content?.text === "string" && content.text.trim()) sawText = true;
			}
		});
		mcp.beginTurn(tools, {
			onToolStart(proposed) {
				if (!dispatched || !eligible() || call || proposed.name !== input.tool.name) {
					failed = true; cancel(); throw new Error("Unadmitted optional lesson tool");
				}
				call = proposed;
				return { assistantMessage: { ...createAssistantSnapshot(input.model), content: [proposed] }, context: { messages: [], tools } };
			},
			onToolEnd(outcome) {
				if (outcome.isError || outcome.toolCall.id !== call?.id || !eligible()) failed = true;
				return true; // revoke this tool's admission before sending the only acknowledgement
			},
			onToolResponse() { failed = true; cancel(); },
			onTransportFailure() { failed = true; cancel(); },
			onStop() { confirmed = true; cancel(); },
		});
		signal.addEventListener("abort", cancel, { once: true });
		if (!eligible()) return;
		dispatched = true;
		result = await client.request<AcpPromptResult>("session/prompt", {
			sessionId,
			prompt: [{ type: "text", text: [
				"LearnHarness automatic check, not a new message or answer from the learner.",
				"The prior tutor feedback is already visible. If it omitted a required graded question that belongs now, call "
					+ input.tool.name + " once with a complete predict or check question and a valid plan node. No prose.",
				"Otherwise reply only NO_QUESTION. Decline for a deliberate pause, repair-only feedback, a wrap-up, a pending question, or any uncertainty.",
			].join(" ") }],
		}, { signal });
		closing = true;
		await mcp.endTurn();
		if (!eligible()) return;
		await client.closeSession(sessionId);
		if (!await client.closeAndWait()) return;
	} catch { return; }
	finally {
		signal.removeEventListener("abort", cancel);
		await mcp?.close().catch(() => undefined);
		if (await client?.closeAndWait() !== false && cwd) await rm(cwd, { force: true, recursive: true }).catch(() => undefined);
		lease.__lhNativeOptionalLessonActive = false;
	}
	if (!call || !confirmed || sawText || !eligible() || !["cancelled", "end_turn"].includes(result?.stopReason ?? "")) return;
	// Never persist the speculative session ID, control text or private updates.
	return { ...createAssistantSnapshot(input.model), id: randomUUID(), content: [call], stopReason: "toolUse",
		...(result?.usage ? { usage: acpUsage(result.usage) } : {}) };
}
