import React, { act } from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { StickToBottom, useStickToBottom } from "use-stick-to-bottom";
import { DockOverlay } from "../components/chat.tsx";
import type { PluginQuestionEditorHandle, PluginQuestionSnapshot } from "../src/core/plugin-questions.ts";
import { mountPluginChrome } from "./helpers/plugin-chrome.tsx";

(globalThis as Record<string, unknown>).React = React;

const pending = {
	key: "pending", toolCallId: "pending", messageId: "message", contentIndex: 0, tool: "explain",
	input: { type: "check", nodeId: "node", question: "Explain the result.", correctAnswer: "Fixture" },
};
const pluginQuestion: PluginQuestionSnapshot = {
	protocolVersion: 1, pluginId: "fixture", typeId: "code", label: "Code", variant: "teach",
	questionId: "pending", contractVersion: 1, occurrence: { messageId: "message", contentIndex: 0, toolCallId: "pending", toolName: "code" },
	input: { question: "Write an answer.", type: "check", nodeId: "node", payload: {} },
	questionSchema: { type: "object" }, answerSchema: { type: "string" }, showThinking: false, requiresAnswerRefinement: false,
};

async function fixture(plugin = false) {
	const draft = { answer: { status: "empty" as const }, thinking: "", readingThinking: "" };
	let submitted = 0;
	let finishMount: (() => void) | undefined;
	function Scene() {
		const scroll = useStickToBottom();
		return <StickToBottom instance={{ ...scroll, scrollToBottom: async () => true }}>
			<button data-testid="outside">Outside</button>
			<DockOverlay pending={plugin ? null : pending} pluginQuestion={plugin ? pluginQuestion : undefined}
				pluginDraft={plugin ? draft : undefined} pluginAvailable pluginReady unreadablePlugin={false} reconciliation="ready"
				onPrepareBuiltin={() => { submitted++; }} onBuiltinPendingInput={() => false} onPrepareThinking={() => {}} pendingThinkingInput={false}
				onPreparePluginQuestion={async () => { submitted++; return true; }} preparing={false} preparationStatus={null}
				onPluginMicAvailable={() => {}} onPluginSend={async () => { submitted++; return true; }} onPluginDismiss={async () => {}} onRetrySync={() => {}}
				onSaveQuestionDraft={() => {}} practice={null} compactionRunning={false} onSubmitThinking={() => {}}
				requiresReveal readingThinking="" readingThinkingRevision={0} onReadingThinking={() => {}} phase="teach"
				turns={[]} contextTokens={null} cliContextWindow={null} composer={null} onSubmitAnswer={() => { submitted++; }}
				chatId="fixture" onModelChange={() => {}} onReserve={() => {}} queuedSteers={[]} />
		</StickToBottom>;
	}
	const mounted = await mountPluginChrome({ activate(context) {
		context.registerQuestionRenderer({ id: "code", supportedContractVersions: [1], mountAnswerEditor(container) {
			const answer = container.ownerDocument.createElement("textarea");
			answer.dataset.testid = "plugin-answer-field";
			container.append(answer);
			return new Promise<PluginQuestionEditorHandle>(resolve => {
				finishMount = () => resolve({ focus: () => answer.focus(), update() {}, dispose() {} });
			});
		} });
	} }, <Scene />, {
		prepareDom(dom) {
			const savedObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
			Object.assign(globalThis, { ResizeObserver: class { observe() {} disconnect() {} } });
			const prototype = dom.window.HTMLElement.prototype;
			Object.assign(prototype, { getAnimations: () => [], animate: () => ({ finished: Promise.resolve(), cancel() {} }) });
			return () => {
				if (savedObserver) Object.defineProperty(globalThis, "ResizeObserver", savedObserver);
				else Reflect.deleteProperty(globalThis, "ResizeObserver");
				Reflect.deleteProperty(prototype, "getAnimations");
				Reflect.deleteProperty(prototype, "animate");
			};
		},
		fetch: async input => String(input) === "/api/models"
			? Response.json({ providers: [], models: [], slots: {} })
			: Response.json({}),
	});
	const find = (selector: string) => mounted.document.querySelector<HTMLElement>(selector)!;
	const press = async (target: HTMLElement, modifiers = {}) => {
		const event = Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Enter", ...modifiers });
		await act(async () => { target.dispatchEvent(event); });
		return event;
	};
	return {
		...mounted, find, press,
		async adoptEditor() { assert.ok(finishMount); await act(async () => { finishMount?.(); }); },
		get submitted() { return submitted; },
	};
}

for (const from of ["body", "reading", "button", "pointer"] as const) {
	test(`revealing a native check from ${from} moves focus only for keyboard input`, async () => {
		const f = await fixture();
		try {
			const invitation = f.find('[data-testid="teach-check-reveal"]');
			assert.ok(invitation);
			const answer = f.find('[data-testid="answer-field"] [data-file-path-input]');
			assert.ok(answer);
			if (from === "body" || from === "reading") {
				const origin = from === "body" ? f.document.body : f.find('[data-testid="reading-thinking-field"] [data-file-path-input]');
				origin.focus();
				assert.equal((await f.press(origin, { shiftKey: true })).defaultPrevented, false);
				assert.equal((await f.press(origin, { isComposing: true })).defaultPrevented, false);
				assert.equal(f.find('[data-testid="teach-check-reveal"]'), invitation);
				assert.equal((await f.press(origin)).defaultPrevented, true);
			} else {
				invitation.focus();
				await act(async () => {
					invitation.dispatchEvent(Object.assign(new window.Event("click", { bubbles: true }), { detail: from === "button" ? 0 : 1 }));
				});
			}
			assert.equal(f.find('[data-testid="teach-check-reveal"]'), null);
			assert.equal(f.document.activeElement === answer, from !== "pointer");
			assert.equal(f.submitted, 0);
		} finally { await f.close(); }
	});
}

for (const newerFocus of [false, true]) {
	test(`a delayed plugin answer editor respects ${newerFocus ? "newer focus" : "the opening Enter"}`, async () => {
		const f = await fixture(true);
		try {
			assert.equal((await f.press(f.document.body)).defaultPrevented, true);
			const answer = f.find('[data-testid="plugin-answer-field"]');
			assert.ok(answer);
			assert.equal(f.document.activeElement, f.document.body);
			const outside = f.find('[data-testid="outside"]');
			if (newerFocus) outside.focus();
			await f.adoptEditor();
			assert.equal(f.document.activeElement, newerFocus ? outside : answer);
			assert.equal(f.submitted, 0);
		} finally { await f.close(); }
	});
}
