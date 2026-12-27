/**
 * Claude Code provider driven through the real chat handler: a learner-facing
 * question ends the turn while the CLI process waits on the held MCP call, and
 * the learner's answer arrives later as that call's tool result.
 *
 * The runClaude seam spawns tests/fixtures/claude-code/fake-claude.mjs, one
 * scenario per spawn, so the spawn count shows whether the answer continued
 * the waiting process or started a fresh one with a replay.
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test, { after, type TestContext } from "node:test";

import type { ClaudeStreamOptions, RunClaude } from "../src/agent/claude-code/stream.ts";
import type { PiEngine } from "../src/agent/models.ts";

// Opt-in writes must not race another test process's settings record.
const testData = mkdtempSync(join(tmpdir(), "lh-cli-harness-data-"));
process.env.LH_DATA_DIR = testData;
after(() => rmSync(testData, { recursive: true, force: true }));
const { PATHS, SETTINGS_FILE } = await import("../config.ts");
const { readSettings, writeSettings } = await import("../src/store/settings.ts");
const { LIVE_PROCESS_IDLE_TIMEOUT_MS, liveProcessIdleTimeoutMs } = await import("../src/agent/claude-code/live-processes.ts");
const { CLAUDE_CODE_MODELS } = await import("../src/agent/claude-code/provider.ts");
const { createClaudeCodeStreamFunction } = await import("../src/agent/claude-code/stream.ts");
const { createTeacherAgent } = await import("../src/agent/teacher-agent.ts");
const { cliContextWindowOf, danglingQuestionOf } = await import("../src/core/native-messages.ts");
const { handleChatRequest } = await import("../src/server/chat-handler.ts");
const { isTurnRunning } = await import("../src/server/turn-liveness.ts");
const { runningTurn } = await import("../src/server/turn-runs.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { graphStore } = await import("../src/store/graph.ts");
const { graphCoverage } = await import("../src/store/coverage.ts");
const { createPluginLearningData } = await import("../src/server/plugin-learning.ts");
const { copyPluginSubmissionHistory } = await import("../src/core/plugin-submissions.ts");
const { projectView } = await import("../src/core/view.ts");

const FAKE_CLAUDE = fileURLToPath(new URL("./fixtures/claude-code/fake-claude.mjs", import.meta.url));
const TEXT_FIXTURE = fileURLToPath(new URL("./fixtures/claude-code/text.jsonl", import.meta.url));
const TURN_TIMEOUT_MS = 8000;

const ASK_ID = "toolu_harness_ask";
const ASK_INPUT = { question: "What do you already know about sockets?" };
const ANSWER_TEXT = "Only that they carry bytes between programs";

type FakeRun = { runClaude: RunClaude; children: ChildProcessWithoutNullStreams[]; stdinFiles: string[] };

function streamEvent(event: object): string {
	return JSON.stringify({ type: "stream_event", event });
}

function toAskScenario(): string[] {
	return [
		streamEvent({ type: "message_start", message: { usage: {} } }),
		streamEvent({
			type: "content_block_start",
			index: 0,
			content_block: { type: "tool_use", id: ASK_ID, name: "mcp__learnharness__ask_user_question", input: {} },
		}),
		streamEvent({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(ASK_INPUT) } }),
		streamEvent({ type: "content_block_stop", index: 0 }),
		streamEvent({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: {} }),
		streamEvent({ type: "message_stop" }),
		JSON.stringify({ fake: "call", id: ASK_ID, name: "ask_user_question", arguments: ASK_INPUT }),
		JSON.stringify({ fake: "reply" }),
	];
}

function createFakeRun(t: TestContext, scenarios: string[][]): FakeRun {
	const settings = readSettings();
	writeSettings({ ...(settings ?? { version: 1 }), claudeCode: { enabled: true } });
	t.after(() => { if (settings) writeSettings(settings); else rmSync(SETTINGS_FILE, { force: true }); });
	const dir = mkdtempSync(join(tmpdir(), "claude-code-harness-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	// Satisfy the real presence gate; this marker is NEVER executed. All work
	// below goes through the injected Node fake-CLI seam, not an installed CLI.
	writeFileSync(join(dir, process.platform === "win32" ? "claude.exe" : "claude"), "", { mode: 0o755 });
	const savedPath = process.env.PATH;
	process.env.PATH = `${dir}${delimiter}${savedPath ?? ""}`;
	t.after(() => { if (savedPath === undefined) delete process.env.PATH; else process.env.PATH = savedPath; });

	const children: ChildProcessWithoutNullStreams[] = [];
	const stdinFiles: string[] = [];

	const runClaude: RunClaude = (args, options) => {
		const scenario = scenarios[children.length];
		assert.ok(scenario, `unexpected spawn #${children.length + 1}`);

		const scenarioFile = join(dir, `scenario-${children.length}.jsonl`);
		const stdinFile = join(dir, `stdin-${children.length}.jsonl`);
		writeFileSync(scenarioFile, `${scenario.join("\n")}\n`);

		const child = spawn(process.execPath, [FAKE_CLAUDE, ...args], {
			cwd: options.cwd,
			env: { ...options.env, FAKE_CLAUDE_SCENARIO: scenarioFile, FAKE_CLAUDE_STDIN: stdinFile },
			stdio: ["pipe", "pipe", "pipe", "ipc"],
		}) as ChildProcessWithoutNullStreams;
		t.after(() => child.kill("SIGKILL"));

		children.push(child);
		stdinFiles.push(stdinFile);
		return child;
	};

	return { runClaude, children, stdinFiles };
}

function createClaudeCodeChat(t: TestContext): string {
	const chat = chatStore.createChat("Claude Code: question answered later");
	chatStore.saveSettings(chat.id, { model: { provider: "claude-code", id: "sonnet" } });
	t.after(() => unlinkSync(join(PATHS.chats, `${chat.id}.json`)));

	return chat.id;
}

function createAgentFactory(fakeRun: FakeRun, modelInputs?: string[]): Parameters<typeof handleChatRequest>[1] {
	const model = CLAUDE_CODE_MODELS.find((candidate) => candidate.id === "sonnet");
	assert.ok(model);

	const stream = createClaudeCodeStreamFunction(fakeRun.runClaude);
	const engine: PiEngine = { model, streamFn: (model, context, options) => {
		modelInputs?.push(JSON.stringify(context.messages));
		return stream(model, context, options);
	} };

	return (options) => createTeacherAgent(undefined, { engine, chatId: options.chatId, messages: options.messages });
}

async function runChatTurn(chatId: string, input: object, agentFactory: Parameters<typeof handleChatRequest>[1]): Promise<string> {
	const request = new Request("http://test/api/chat", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ chatId, input }),
	});

	const ack = await handleChatRequest(request, agentFactory);
	assert.equal(ack.status, 200, await ack.clone().text());

	const handle = runningTurn(chatId);
	const wire = handle ? await new Response(handle.subscribe()).text() : "";

	const deadline = Date.now() + TURN_TIMEOUT_MS;
	while (isTurnRunning(chatId)) {
		assert.ok(Date.now() < deadline, "turn did not settle");
		await sleep(10);
	}
	return wire;
}

function toAnswerInput(): object {
	return {
		type: "answer",
		toolCallId: ASK_ID,
		answer: { kind: "ask", questionText: ASK_INPUT.question, dontKnow: false, answers: [], text: ANSWER_TEXT, answeredAt: new Date().toISOString() },
	};
}

function getLastAssistantText(chatId: string): string {
	const messages = chatStore.getChat(chatId)?.messages ?? [];
	const assistant = messages.findLast((message) => message.role === "assistant");
	assert.ok(assistant?.role === "assistant");

	return assistant.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
}

async function waitForExit(child: ChildProcessWithoutNullStreams): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null) return;

	await once(child, "exit", { signal: AbortSignal.timeout(TURN_TIMEOUT_MS) });
}

test("disabled opt-in refuses a saved CLI chat before write-ahead, liveness, or agent creation", async (t) => {
	const fakeRun = createFakeRun(t, [toAskScenario()]);
	const chatId = createClaudeCodeChat(t);
	writeSettings({ ...(readSettings() ?? { version: 1 }), claudeCode: { enabled: false } });
	const before = chatStore.getChat(chatId)!.messages;
	const response = await handleChatRequest(new Request("http://test/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ chatId, input: { type: "text", text: "must not start" } }) }), () => assert.fail("disabled work must not build an agent"));
	assert.equal(response.status, 503);
	assert.match((await response.json()).error, /Enable and set it up in Settings/);
	assert.equal(isTurnRunning(chatId), false); assert.equal(fakeRun.children.length, 0);
	assert.deepEqual(chatStore.getChat(chatId)!.messages, before);
	assert.deepEqual(chatStore.getChat(chatId)!.settings?.model, { provider: "claude-code", id: "sonnet" });
});

test("switching off blocks future requests but does not interrupt an already admitted CLI turn", async (t) => {
	const scenario = [JSON.stringify({ fake: "checkpoint" }), JSON.stringify({ fake: "wait-for-message" }), ...readFileSync(TEXT_FIXTURE, "utf8").trim().split("\n")];
	const fakeRun = createFakeRun(t, [scenario]);
	const run = fakeRun.runClaude;
	let ready!: (child: ChildProcessWithoutNullStreams) => void;
	let failed!: (error: unknown) => void;
	const checkpoint = new Promise<ChildProcessWithoutNullStreams>((resolve, reject) => { ready = resolve; failed = reject; });
	fakeRun.runClaude = async (args, options) => {
		const child = await run(args, options); assert(child);
		void once(child, "message", { signal: AbortSignal.timeout(TURN_TIMEOUT_MS) }).then(() => ready(child), failed);
		return child;
	};
	const chatId = createClaudeCodeChat(t);
	const response = await handleChatRequest(new Request("http://test/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ chatId, input: { type: "text", text: "complete this admitted fixture" } }) }), createAgentFactory(fakeRun));
	assert.equal(response.status, 200);
	const child = await checkpoint;
	const handle = runningTurn(chatId); assert(handle);
	const finished = new Response(handle.subscribe()).text();
	writeSettings({ ...(readSettings() ?? { version: 1 }), claudeCode: { enabled: false } });
	assert.equal(child.signalCode, null, "opt-out must not kill an already running process");
	child.send("continue"); await finished;
	assert(getLastAssistantText(chatId).length > 0, "the admitted turn completes normally");
	assert.equal(readSettings()?.claudeCode?.enabled, false);
	await waitForExit(child);
});

test("a question answered before the idle timeout continues the waiting CLI process with the answer", async (t) => {
	const fakeRun = createFakeRun(t, [toAskScenario()]);
	const run = fakeRun.runClaude;
	fakeRun.runClaude = (args, options) => run(args, { ...options, env: { ...options.env, FAKE_CLAUDE_WINDOW: "200000" } });
	const agentFactory = createAgentFactory(fakeRun);
	const chatId = createClaudeCodeChat(t);

	await runChatTurn(chatId, { type: "text", text: "teach me sockets" }, agentFactory);

	assert.equal(danglingQuestionOf(chatStore.getChat(chatId)?.messages ?? [])?.toolCallId, ASK_ID);
	const [waiting] = fakeRun.children;
	assert.ok(waiting);
	assert.equal(waiting.exitCode, null, "the CLI process should wait on the held question call");

	await runChatTurn(chatId, toAnswerInput(), agentFactory);

	assert.equal(fakeRun.children.length, 1);
	assert.deepEqual(cliContextWindowOf(chatStore.getChat(chatId)!.messages), { model: "claude-code:sonnet", tokens: 200000 });
	assert.deepEqual(cliContextWindowOf(JSON.parse(readFileSync(join(PATHS.chats, `${chatId}.json`), "utf8")).messages), { model: "claude-code:sonnet", tokens: 200000 });
	assert.ok(getLastAssistantText(chatId).includes(ANSWER_TEXT), getLastAssistantText(chatId));
	await waitForExit(waiting);
});

test("a question pauses later calls from the same CLI response until the learner answers", async (t) => {
	const secondId = "toolu_second_question";
	const secondQuestion = "What do you want to learn next?";
	const scenario = toAskScenario();
	scenario.splice(4, 0,
		streamEvent({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: secondId, name: "mcp__learnharness__ask_user_question", input: {} } }),
		streamEvent({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: JSON.stringify({ question: secondQuestion }) } }),
		streamEvent({ type: "content_block_stop", index: 1 }),
	);
	scenario.splice(scenario.length - 1, 0, JSON.stringify({ fake: "call", id: secondId, name: "ask_user_question", arguments: { question: secondQuestion } }));
	const fakeRun = createFakeRun(t, [scenario]);
	const factory = createAgentFactory(fakeRun);
	const chatId = createClaudeCodeChat(t);
	await runChatTurn(chatId, { type: "text", text: "teach me sockets" }, factory);
	assert.equal(danglingQuestionOf(chatStore.getChat(chatId)?.messages ?? [])?.toolCallId, ASK_ID);
	assert.equal(JSON.stringify(chatStore.getChat(chatId)?.messages).includes(secondId), false, "unadmitted second question must not be posed or persisted");
	await runChatTurn(chatId, toAnswerInput(), factory);
	assert.equal(danglingQuestionOf(chatStore.getChat(chatId)?.messages ?? [])?.toolCallId, secondId);
	await runChatTurn(chatId, {
		type: "answer", toolCallId: secondId,
		answer: { kind: "ask", questionText: secondQuestion, dontKnow: false, answers: [], text: "HTTP next", answeredAt: new Date().toISOString() },
	}, factory);
	assert.equal(fakeRun.children.length, 1);
	assert.ok(getLastAssistantText(chatId).includes(ANSWER_TEXT));
	assert.ok(getLastAssistantText(chatId).includes("HTTP next"));
	await waitForExit(fakeRun.children[0]!);
});

test("an individually cancelled MCP question queued behind a learner wait never executes", async (t) => {
	const cancelledId = "toolu_cancelled_question";
	const question = "This cancelled question must never be posed";
	const scenario = toAskScenario();
	scenario.splice(4, 0,
		streamEvent({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: cancelledId, name: "mcp__learnharness__ask_user_question", input: {} } }),
		streamEvent({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: JSON.stringify({ question }) } }),
		streamEvent({ type: "content_block_stop", index: 1 }),
	);
	scenario.splice(scenario.length - 2, 2,
		JSON.stringify({ fake: "start-call", id: ASK_ID, name: "ask_user_question", arguments: ASK_INPUT }),
		JSON.stringify({ fake: "wait-for-message" }),
		JSON.stringify({ fake: "start-call", id: cancelledId, name: "ask_user_question", arguments: { question } }),
		JSON.stringify({ fake: "cancel-call", id: cancelledId }),
		JSON.stringify({ fake: "checkpoint" }),
		JSON.stringify({ fake: "reply" }),
	);
	const fakeRun = createFakeRun(t, [scenario]);
	const factory = createAgentFactory(fakeRun);
	const chatId = createClaudeCodeChat(t);
	await runChatTurn(chatId, { type: "text", text: "teach me sockets" }, factory);
	assert.equal(danglingQuestionOf(chatStore.getChat(chatId)?.messages ?? [])?.toolCallId, ASK_ID);
	const child = fakeRun.children[0]!;
	const cancelledOnServer = once(child, "message", { signal: AbortSignal.timeout(TURN_TIMEOUT_MS) });
	child.send("queue and cancel B");
	assert.deepEqual((await cancelledOnServer)[0], { fake: "checkpoint" });
	await runChatTurn(chatId, toAnswerInput(), factory);
	assert.equal(fakeRun.children.length, 1);
	assert.equal(danglingQuestionOf(chatStore.getChat(chatId)?.messages ?? []), null);
	assert.equal(JSON.stringify(chatStore.getChat(chatId)?.messages).includes(cancelledId), false, "cancelled B must never reach native tool execution or persistence");
	assert.ok(getLastAssistantText(chatId).includes(ANSWER_TEXT));
	await waitForExit(child);
});

test("a question answered after the idle timeout starts a fresh CLI process that replays the question and answer", async (t) => {
	liveProcessIdleTimeoutMs.current = 300;
	t.after(() => (liveProcessIdleTimeoutMs.current = LIVE_PROCESS_IDLE_TIMEOUT_MS));

	const fakeRun = createFakeRun(t, [toAskScenario(), readFileSync(TEXT_FIXTURE, "utf8").split("\n").filter(Boolean)]);
	const agentFactory = createAgentFactory(fakeRun);
	const chatId = createClaudeCodeChat(t);

	await runChatTurn(chatId, { type: "text", text: "teach me sockets" }, agentFactory);

	const [waiting] = fakeRun.children;
	assert.ok(waiting);
	assert.equal(waiting.exitCode, null, "the CLI process should wait on the held question call");
	await waitForExit(waiting);

	await runChatTurn(chatId, toAnswerInput(), agentFactory);

	assert.equal(fakeRun.children.length, 2);
	assert.equal(getLastAssistantText(chatId), "hello there");

	const replay = readFileSync(fakeRun.stdinFiles[1] ?? "", "utf8");
	assert.ok(replay.includes("[tool call mcp__learnharness__ask_user_question]"), replay);
	assert.ok(replay.includes(ASK_INPUT.question), replay);
	assert.ok(replay.includes("[tool result mcp__learnharness__ask_user_question]"), replay);
	assert.ok(replay.includes(ANSWER_TEXT), replay);
});

function toolUseLines(index: number, id: string, name: string, input: object | string): string[] {
	return [
		streamEvent({ type: "content_block_start", index, content_block: { type: "tool_use", id, name, input: {} } }),
		streamEvent({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: typeof input === "string" ? input : JSON.stringify(input) } }),
		streamEvent({ type: "content_block_stop", index }),
	];
}

function toolBatch(...blocks: string[][]): string[] {
	return [
		streamEvent({ type: "message_start", message: { usage: {} } }),
		...blocks.flat(),
		streamEvent({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: {} }),
		streamEvent({ type: "message_stop" }),
	];
}

for (const rejection of ["bare-name", "invalid-json"] as const) test(`a send_to_user with ${rejection} rejection holds the question until the message is resent through MCP (#791)`, async (t) => {
	const explanation = "A SYN carries the client's initial sequence number.";
	const quiz = {
		type: "check", nodeId: "tcp-syn", question: "What does a SYN carry?",
		options: [{ label: "The client's initial sequence number" }, { label: "A port number" }],
		correctAnswer: "The client's initial sequence number", explanation: "The SYN announces where the client's numbering starts.",
	};
	const rejectedId = "toolu_rejected_send";
	const firstQuizId = "toolu_quiz_before_resend";
	const resendId = "toolu_send_resent";
	const quizId = "toolu_quiz_after_resend";
	const bare = rejection === "bare-name";
	const reasonText = bare ? "bare tool name" : "invalid JSON input";
	const rejectedOutput = bare
		? toolUseLines(0, rejectedId, "send_to_user", { message: explanation })
		: toolUseLines(0, rejectedId, "mcp__learnharness__send_to_user", JSON.stringify({ message: explanation }).slice(0, -1));
	const cliError = bare ? "Error: No such tool available: send_to_user"
		: "InputValidationError: mcp__learnharness__send_to_user was called with input that could not be parsed as JSON.";
	const scenario = [
		// The CLI rejects the first message call itself; the valid question reaches MCP.
		...toolBatch(rejectedOutput, toolUseLines(1, firstQuizId, "mcp__learnharness__quiz", quiz)),
		JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: rejectedId, is_error: true, content: `<tool_use_error>${cliError}</tool_use_error>` }] } }),
		JSON.stringify({ fake: "call", id: firstQuizId, name: "quiz", arguments: quiz }),
		// Its correction once both errors are back: the message through MCP, then the question.
		...toolBatch(toolUseLines(0, resendId, "mcp__learnharness__send_to_user", { message: explanation }), toolUseLines(1, quizId, "mcp__learnharness__quiz", quiz)),
		JSON.stringify({ fake: "call", id: resendId, name: "send_to_user", arguments: { message: explanation } }),
		JSON.stringify({ fake: "start-call", id: quizId, name: "quiz", arguments: quiz }),
		JSON.stringify({ fake: "hold" }),
	];
	const fakeRun = createFakeRun(t, [scenario]);
	const chatId = createClaudeCodeChat(t);

	const modelInputs: string[] = [];
	const wire = await runChatTurn(chatId, { type: "text", text: "teach me the TCP handshake" }, createAgentFactory(fakeRun, modelInputs));

	const messages = chatStore.getChat(chatId)?.messages ?? [];
	assert.equal(danglingQuestionOf(messages)?.toolCallId, quizId, "the question waits only after the resent message");
	const firstQuizResult = messages.find((message) => message.role === "toolResult" && message.toolCallId === firstQuizId);
	assert.ok(firstQuizResult?.role === "toolResult" && firstQuizResult.isError, "the first question is rejected");
	assert.ok(JSON.stringify(firstQuizResult.content).includes(reasonText));
	const firstResponse = messages.find((message) => message.role === "assistant" && message.content.some((block) => block.type === "toolCall" && block.id === firstQuizId));
	assert.ok(firstResponse?.role === "assistant");
	assert.deepEqual(firstResponse.content.filter((block) => block.type === "toolCall").map((call) => call.id), [firstQuizId]);

	// Inspect the actual outward carriers, not an isolated metadata stripper.
	// The rejection result is ordinary model-facing feedback; the signal and
	// skipped tool intent themselves never enter any message shape.
	const disk = readFileSync(join(PATHS.chats, `${chatId}.json`), "utf8");
	assert.ok(disk.includes(firstQuizId));
	assert.ok(wire.includes(firstQuizId) && wire.includes(quizId), "subscribed to both responses");
	assert.ok(modelInputs.some(input => input.includes(firstQuizId) && input.includes(reasonText)), "retry sees the rejected quiz result");
	const learning = createPluginLearningData({ directory: PATHS.data, chatStore, graphStore, coverage: graphCoverage,
		isBusy: isTurnRunning, isCompacting: () => false, readMetadata: () => null });
	const pluginRecord = learning.getSession(chatId);
	assert.deepEqual(pluginRecord?.messages, messages);
	const pluginHistory = copyPluginSubmissionHistory(messages);
	assert.equal(pluginHistory.length, messages.length);
	for (const carrier of [disk, wire, ...modelInputs, JSON.stringify(pluginRecord), JSON.stringify(pluginHistory)]) {
		assert.ok(!carrier.includes("cliRejectedBareCalls"), "private rejection metadata must not cross a message boundary");
		assert.ok(!carrier.includes(rejectedId), "skipped call must not enter any outward carrier");
	}

	const parts = projectView(messages).flatMap((message) => message.parts);
	const prose = parts.flatMap((part, index) => (part.type === "text" && part.text === explanation ? [index] : []));
	const question = parts.findIndex((part) => part.type === "tool-quiz" && "toolCallId" in part && part.toolCallId === quizId);
	assert.equal(prose.length, 1, "the learner sees the message once");
	assert.ok(question > prose[0]!, "the message comes before the question");
	assert.equal(fakeRun.children.length, 1);
});

const parityPrevious = {
	type: "check", nodeId: "parity", question: "Which number is even?",
	options: [{ label: "4", value: "four" }, { label: "5", value: "five" }],
	correctAnswer: "four", explanation: "Four is twice two.",
};
const parityQuiz = {
	type: "predict", nodeId: "parity", question: "What happens when you double seven?",
	options: [{ label: "14", value: "fourteen" }, { label: "15", value: "fifteen" }],
	correctAnswer: "fourteen", explanation: "Seven plus seven is fourteen.",
};
const parityExplain = {type:"predict", nodeId:"parity", question:"Why is double any integer even?", correctAnswer:"It is a multiple of two."};
const parityFeedback = "Doubling an integer produces an even number.";
const { newUserMessage, pendingQuestionOf } = await import("../src/core/native-messages.ts");
const { fauxAssistantMessage, fauxToolCall } = await import("@earendil-works/pi-ai");
const { authEnvRecord } = await import("../src/core/auth-env.ts");
const { claudeLessonRoute } = await import("../src/agent/claude-code/api-lesson-route.ts");
const { createClaudeCodeProvider } = await import("../src/agent/claude-code/provider.ts");
const { piModels } = await import("../src/agent/models.ts");
const parityFeedbackInput = { message: parityFeedback };
const ack = JSON.stringify({ fake:"call", id:"toolu_fixture_send", name:"send_to_user", arguments:parityFeedbackInput });
const send = toolBatch(toolUseLines(0, "toolu_fixture_send", "mcp__learnharness__send_to_user", parityFeedbackInput));
const fixedModel = "claude-sonnet-5-5";
const apiKey = "sk-ant-api03-fixture-local-not-a-real-key";
function nativeInit(source = "ANTHROPIC_API_KEY", model = fixedModel, mode = "quiz") {
	return JSON.stringify({type:"system",subtype:"init",apiKeySource:source,claude_code_version:"2.1.351",model,
		tools:["mcp__learnharness__"+mode],mcp_servers:[{name:"learnharness",status:"connected"}]});
}
function callTool(name: string, args: object, id = "toolu_fixture_next") {
	return JSON.stringify({ fake:"start-call", id, name, arguments:args });
}
const hold = JSON.stringify({ fake:"hold" });
function cliEnd(text = "", reason = "end_turn") {
	return [
		streamEvent({ type: "message_start", message: { usage: {} } }),
		...(text ? [streamEvent({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
			streamEvent({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }),
			streamEvent({ type: "content_block_stop", index: 0 })] : []),
		streamEvent({ type: "message_delta", delta: { stop_reason: reason }, usage: {} }),
		streamEvent({ type: "message_stop" }),
	];
}
function seedParity(t: TestContext, mode: "quiz" | "explain", direct = true) {
	const id = createClaudeCodeChat(t);
	if (direct) chatStore.saveSettings(id, {model:{provider:"claude-code",id:"sonnet-direct-api"}});
	chatStore.saveTree(id, { nodes:[{id:"parity", title:"Parity"}], edges:[], version:1 });
	chatStore.saveMessages(id, [
		newUserMessage("Teach me parity."),
		{...fauxAssistantMessage(fauxToolCall("probe_done", {}, {id:"probe"}), {stopReason:"toolUse"}),id:"probe-call"},
		{ id:"probe-result", role:"toolResult", toolCallId:"probe", toolName:"probe_done", content:[], details:{ok:true}, isError:false, timestamp:1 },
		{...fauxAssistantMessage(fauxToolCall(mode, mode === "quiz" ? parityPrevious : {type:"check", nodeId:"parity", question:parityPrevious.question, correctAnswer:"Four is twice two."}, {id:"previous"}), {stopReason:"toolUse"}),id:"previous-question"},
	]);
	return id;
}

function savedEnv(t: TestContext, entries: Record<string,string|undefined>) {
	const old = Object.fromEntries(Object.keys(entries).map(k => [k,process.env[k]]));
	for(const [k,v] of Object.entries(entries)) { if(v===undefined) delete process.env[k]; else process.env[k]=v; }
	t.after(() => { for(const [k,v] of Object.entries(old)) { if(v===undefined) delete process.env[k]; else process.env[k]=v; } });
}

test("Claude extra request opt-in does not admit a subscription, gateway, helper, proxy, another cloud, or app-injected key", t => {
	const yes = { LH_CLAUDE_CODE_FIRST_PARTY_FOLLOW_UP:"1", ANTHROPIC_API_KEY:apiKey };
	assert.ok(claudeLessonRoute(yes));
	for (const bad of [{LH_CLAUDE_CODE_FIRST_PARTY_FOLLOW_UP:"true"}, {ANTHROPIC_API_KEY:"sk-ant-oat01-fixture"}, {ANTHROPIC_BASE_URL:"https://another.invalid"},
		{CLAUDE_CODE_USE_BEDROCK:"1"}, {ANTHROPIC_AUTH_TOKEN:"secret"}, {CLAUDE_CODE_OAUTH_TOKEN:"secret"}, {HTTPS_PROXY:"http://example.invalid"}, {ANTHROPIC_API_KEY_HELPER:"suggestion"}]) {
		assert.equal(claudeLessonRoute({...yes,...bad}),undefined);
	}
	const provenance=authEnvRecord();
	const origReal=provenance.realEnv.has("ANTHROPIC_API_KEY");
	const origFill=provenance.fillGap.has("ANTHROPIC_API_KEY");
	provenance.realEnv.delete("ANTHROPIC_API_KEY");
	provenance.fillGap.add("ANTHROPIC_API_KEY");
	savedEnv(t,yes);
	t.after(()=>{ if(origReal) provenance.realEnv.add("ANTHROPIC_API_KEY"); if(!origFill) provenance.fillGap.delete("ANTHROPIC_API_KEY"); });
	assert.equal(claudeLessonRoute(),undefined,"the launcher cannot use a key injected by LearnHarness's API settings");
});

for (const kind of ["quiz", "explain", "declined", "already posed", "no consent", "pause", "double intents", "API retry", "missing preflight", "wrong API key source", "rotated key", "rotated before ACK", "native alias", "model changed", "abort", "authority revoked on close"] as const) {
	test("Claude verified native optional question: "+kind, { timeout:9000 }, async (t) => {
		const alreadyQuiz = kind === "already posed";
		const mode = kind === "explain" ? "explain" : "quiz";
		const contents = mode === "quiz" ? parityQuiz : parityExplain;
		const showCard = kind === "quiz" || kind === "explain" || alreadyQuiz;
		const shouldTry = ["quiz", "explain", "declined", "double intents", "API retry", "missing preflight", "abort", "authority revoked on close"].includes(kind);
		const nativeAlias = kind === "native alias";
		const replayedPrimary = kind === "rotated before ACK";
		savedEnv(t,{LH_CLAUDE_CODE_FIRST_PARTY_FOLLOW_UP:kind==="no consent" ? undefined : "1",ANTHROPIC_API_KEY:apiKey});
		const nextQuestion=toolUseLines(0,"toolu_fixture_next","mcp__learnharness__"+mode,contents);
		const pose = [...toolBatch(nextQuestion),callTool(mode,contents),hold];
		const wait = [JSON.stringify({ fake:"checkpoint" }),JSON.stringify({ fake:"wait-for-message" })];
		const main = [nativeInit(kind==="wrong API key source" ? "none" : "ANTHROPIC_API_KEY"), ...send,
			...(replayedPrimary ? wait : []), ack,
			...(kind==="rotated key" || kind==="model changed" ? wait : []),
			...(alreadyQuiz ? pose : cliEnd("", kind==="pause" ? "pause_turn" : "end_turn"))];
		const second=[nativeInit("ANTHROPIC_API_KEY",fixedModel,mode),...(kind==="declined" ? cliEnd("NO_QUESTION") : kind==="abort" ? [...wait,...pose]
			: kind==="double intents" ? [...toolBatch(nextQuestion,toolUseLines(1, "toolu_bad_sibling", "mcp__learnharness__"+mode, contents)),callTool(mode,contents),hold]
			: kind==="API retry" ? [JSON.stringify({type:"system",subtype:"api_retry"}),...pose] : pose)];
		const withModels = (scenario: string[]) => scenario.map(line => {
			const raw = JSON.parse(line);
			if (raw.event?.type === "message_start") raw.event.message.model = fixedModel;
			return JSON.stringify(raw);
		});
		const scenarios = shouldTry ? [main,second,[nativeInit(),...cliEnd("Later foreground.")]] : replayedPrimary
			? [main,[nativeInit(),...cliEnd()]] : [main];
		const fake=createFakeRun(t,scenarios.map(withModels));
		const id=seedParity(t,mode,!nativeAlias);
		if(mode==="explain") writeSettings({ ...(readSettings() ?? {version:1}), agent:{tools:{explain:true}} });
		const seen:{args:string[];prompt:string;env:NodeJS.ProcessEnv}[]=[];
		let authorityRevoked = false;
		const stream = createClaudeCodeStreamFunction(async (args, opts) => {
			seen.push({args,prompt:readFileSync(args[args.indexOf("--system-prompt-file")+1]!, "utf8"),env:opts.env});
			const i=seen.length;
			if(i===2 && shouldTry) assert.ok(fake.children[0]!.exitCode!==null || fake.children[0]!.signalCode!==null, "original CLI ended before optional launch");
			const preflight=kind==="missing preflight" && i===2 ? {} : {apiKeySource:"ANTHROPIC_API_KEY",tokenSource:"none"};
			const child=await fake.runClaude(args,{...opts,env:{...opts.env,FAKE_CLAUDE_PREFLIGHT:JSON.stringify(preflight)}});
			if(kind==="authority revoked on close" && i===2) child!.once("close",()=>{ authorityRevoked=true; });
			if(kind==="abort" && i===2) child!.once("message",()=>{ runningTurn(id)?.abort(); });
			if((kind==="rotated key" || replayedPrimary) && i===1) child!.once("message",()=>{ process.env.ANTHROPIC_API_KEY="sk-ant-api03-rotated-fixture"; child!.send("continue"); });
			if(kind==="model changed" && i===1) child!.once("message",()=>{ chatStore.saveSettings(id,{model:{provider:"claude-code",id:"opus-direct-api"}}); child!.send("continue"); });
			return child;
		});
		const models=piModels();
		const realProvider=models.getProvider("claude-code")!;
		models.setProvider(createClaudeCodeProvider((model, context, opts: ClaudeStreamOptions | undefined) => stream(model, context, kind === "authority revoked on close" ? {
			...opts, assertDispatch: () => {
				opts?.assertDispatch?.();
				if (authorityRevoked) throw new DOMException("Saved session permission changed", "AbortError");
			},
		} : opts)));
		t.after(()=>{ models.setProvider(realProvider); });
		const wire=await runChatTurn(id,{type:"answer",toolCallId:"previous",answer:{kind:mode,questionText:parityPrevious.question,dontKnow:true,answers:[],answeredAt:"2026-01-01T00:00:00Z"}},undefined);
		const messages=chatStore.getChat(id)!.messages;
		if (kind === "authority revoked on close") assert.equal(authorityRevoked, true);
		assert.equal(fake.children.length,shouldTry || replayedPrimary ? 2 : 1);
		assert.equal(seen.length, fake.children.length, "no attempted extra process even after a quiet or rejected candidate");
		assert.equal(pendingQuestionOf(messages)?.toolCallId,showCard ? "toolu_fixture_next" : undefined);
		assert.equal(messages.filter(m => m.role==="toolResult" && m.toolCallId==="previous").length,1);
		const delivered=messages.filter(m => m.role==="toolResult" && m.toolCallId==="toolu_fixture_send");
		assert.equal(delivered.length,1);
		assert.equal((delivered[0] as {isError:boolean}).isError,false);
		assert.match(JSON.stringify(delivered),/Message received for display/);
		assert.equal(projectView(messages).flatMap(m=>m.parts).filter(p=>p.type==="text" && p.text===parityFeedback).length,1);
		assert.doesNotMatch(wire+JSON.stringify(messages),/NO_QUESTION|Your feedback is already visible|bad_sibling|sk-ant-api03/);
		assert.ok(!seen[0]!.prompt.includes("NO_QUESTION"));
		assert.equal(seen[0]!.args.includes("--bare"),!nativeAlias);
		assert.equal(seen[0]!.env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST,nativeAlias ? undefined : "1");
		assert.equal(seen[0]!.args[seen[0]!.args.indexOf("--model")+1],"sonnet");
		if (replayedPrimary) {
			assert.equal(seen[1]!.env.ANTHROPIC_API_KEY,"sk-ant-api03-rotated-fixture");
			assert.ok(!seen[1]!.prompt.includes("NO_QUESTION"),"a fresh replay cannot inherit the earlier delivery's permission");
		}
		if(shouldTry) {
			const optional=seen[1]!;
			assert.equal(optional.args[optional.args.indexOf("--allowedTools")+1],"mcp__learnharness__"+mode);
			assert.equal(optional.args[optional.args.indexOf("--max-turns")+1],"1");
			assert.equal(optional.args[optional.args.indexOf("--model")+1],fixedModel);
			assert.ok(optional.args.includes("--no-session-persistence"));
			assert.equal(optional.env.CLAUDE_CODE_MAX_RETRIES,"0");
			assert.equal(optional.env.ANTHROPIC_API_KEY,apiKey);
			assert.equal(optional.env.ANTHROPIC_BASE_URL,"https://api.anthropic.com");
			assert.equal(optional.env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST,"1");
			assert.match(optional.prompt,/NO_QUESTION/);
			await Promise.all(fake.children.slice(0,2).map(waitForExit));
			if(kind==="missing preflight") {
				assert.throws(()=>readFileSync(fake.stdinFiles[1]!,"utf8"),{code:"ENOENT"},"never send prompt to an unattested child");
			} else {
				assert.match(readFileSync(fake.stdinFiles[1]!,"utf8"),/Doubling an integer produces an even number/);
			}
		}
		if(kind==="quiz") {
			await runChatTurn(id,{type:"answer",toolCallId:"toolu_fixture_next",answer:{kind:"quiz",questionText:parityQuiz.question,dontKnow:true,answers:[],answeredAt:"2026-01-01T00:00:01Z"}},undefined);
			assert.equal(fake.children.length,3,"the selected proposal is answered via ordinary new CLI replay, not an optional lease");
			assert.match(readFileSync(fake.stdinFiles[2]!,"utf8"),/What happens when you double seven/);
			assert.doesNotMatch(readFileSync(fake.stdinFiles[2]!,"utf8")+seen[2]!.prompt,/NO_QUESTION|Your feedback is already visible/);
		}
	});
}
