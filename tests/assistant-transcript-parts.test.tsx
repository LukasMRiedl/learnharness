import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { AssistantTranscriptParts } from "../components/assistant-transcript-parts.tsx";
import type { LhViewPart } from "../src/core/view.ts";
import { installModalDom } from "./modal-dom.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });
const step: LhViewPart = { type: "step-start" };
let root: Root | undefined;
let restoreDom: (() => void) | undefined;
afterEach(async () => {
	await act(async () => { root?.unmount(); });
	root = undefined;
	restoreDom?.();
});

async function render(parts: LhViewPart[], isStreaming = false, boundary?: number, addAnswer?: (text: string) => void, activeMarkdownPartId?: string) {
	if (!root) {
		restoreDom = installModalDom(dom);
		root = createRoot(document.body);
	}
	await act(async () => {
		root!.render(<AssistantTranscriptParts parts={parts} isStreaming={isStreaming} activeMarkdownPartId={activeMarkdownPartId}
			hasStepBoundary={index => index === boundary}
			renderAnswerAction={addAnswer && (text => <button data-answer-action onClick={() => addAnswer(text)}>Add</button>)}
			renderPart={(part, index, answerAction) => <div key={index} data-part={index}>{answerAction}{part.text ?? part.type}</div>}
		/>);
	});
}

const triggers = () => [...document.querySelectorAll<HTMLButtonElement>('[data-slot="collapsible-trigger"]')];
const reasoning = (text: string): LhViewPart => ({ type: "reasoning", text });

test("one initially closed section contains thoughts and expandable tool details across provider steps", async () => {
	const read: LhViewPart = { type: "tool-read", state: "output-available", input: { path: "lecture.md" }, output: "Lecture excerpt" };
	const ls: LhViewPart = { type: "tool-ls", state: "output-error", input: { path: "missing" }, errorText: "Folder missing" };
	await render([step, reasoning("First thought"), ls, step, reasoning("Next thought"), read,
		step, { type: "text", text: "Visible lesson" }, { type: "tool-quiz" }, { type: "tool-demo" }]);

	assert.equal(triggers().length, 1);
	const [trigger] = triggers();
	assert.equal(trigger!.getAttribute("aria-expanded"), "false");
	assert.doesNotMatch(document.body.textContent ?? "", /First thought|Lecture excerpt|Folder missing/);
	assert.equal(document.querySelector('[data-part="3"]'), null, "internal step divider is folded away");
	for (const text of ["Visible lesson", "tool-quiz", "tool-demo"]) {
		assert.ok(document.body.textContent?.includes(text));
	}

	await act(async () => { trigger!.click(); });
	const section = trigger!.closest('[data-slot="collapsible"]')!;
	const details = [...section.querySelectorAll("details")];
	assert.equal(trigger!.getAttribute("aria-expanded"), "true");
	assert.deepEqual(details.map(card => card.getAttribute("data-tool")), ["ls", "read"]);
	assert.ok(details.every(card => !card.hasAttribute("open")));
	assert.match(section.textContent ?? "", /First thought.*Folder missing.*Next thought.*Lecture excerpt/s);
	assert.equal(section.textContent?.includes("Visible lesson"), false);

	await act(async () => { trigger!.click(); });
	assert.equal(trigger!.getAttribute("aria-expanded"), "false");
	assert.equal(section.querySelector("details"), null);
});

test("learner content and visible step boundaries retain their original order", async () => {
	await render([step, reasoning("Before"), { type: "tool-quiz" }, step, reasoning("After question"),
		step, reasoning("After teaching divider")], false, 5);
	assert.equal(triggers().length, 3);
	assert.deepEqual([...document.body.children].map(element => element.getAttribute("data-part")),
		["0", null, "2", "3", null, "5", null]);
	for (const trigger of triggers()) await act(async () => { trigger.click(); });
	assert.match(document.body.textContent ?? "", /Before.*tool-quiz.*After question.*step-start.*After teaching divider/s);
});

test("a tool-only streamed run keeps one collapsed trigger as later thoughts arrive", async () => {
	const read: LhViewPart = { type: "tool-read", state: "input-streaming", input: { path: "lecture.md" } };
	await render([step, read], true);
	const [trigger] = triggers();
	assert.equal(triggers().length, 1);
	assert.equal(trigger!.getAttribute("aria-expanded"), "false");
	assert.ok(trigger!.querySelector('[aria-label="Thinking"]'));
	const nextThought = { ...reasoning("Next thought"), id: "next-thought" };
	await render([step, { ...read, state: "output-available" }, step, nextThought], true, undefined, undefined, nextThought.id);
	assert.deepEqual(triggers(), [trigger]);
	assert.equal(trigger!.getAttribute("aria-expanded"), "false");
	assert.ok(trigger!.querySelector('[aria-label="Thinking"]'));

	await render([step, { ...read, state: "output-available" }, step, nextThought,
		{ type: "text", text: "Visible lesson" }], false);
	assert.deepEqual(triggers(), [trigger]);
	assert.equal(trigger!.textContent, "AGENT’S THINKING");
	assert.equal(document.querySelector('[data-part="4"]')?.textContent, "Visible lesson");
});

test("grouped thinking repairs only the active Markdown part and settles before the turn ends", async () => {
	const earlier = { ...reasoning("earlier **literal"), id: "earlier" };
	const active = { ...reasoning("current **bold"), id: "current" };
	const parts = [step, earlier, step, active];
	await render(parts, true, undefined, undefined, active.id);
	const [trigger] = triggers();
	await act(async () => { trigger!.click(); });
	const section = trigger!.closest('[data-slot="collapsible"]')!;
	assert.match(section.textContent ?? "", /earlier \*\*literal/);
	assert.deepEqual([...section.querySelectorAll("strong")].map(node => node.textContent), ["bold"]);

	await render(parts, true);
	assert.match(section.textContent ?? "", /current \*\*bold/);
	assert.equal(section.querySelector("strong"), null);
	assert.equal(trigger!.querySelector('[aria-label="Thinking"]'), null);
});

test("the first complete answer after thinking has one action on the thinking row", async () => {
	const added: string[] = [];
	const addAnswer = (text: string) => { added.push(text); };
	const first = "  Answer with **Markdown**\n";
	const second = "More detail";
	const think = [step, reasoning("Private thought"), step];
	await render([...think, { type: "text", text: first, state: "streaming" }], true, undefined, addAnswer);
	const [trigger] = triggers();
	assert.equal(document.querySelector("[data-answer-action]"), null);

	await render([...think, { type: "text", text: first }, { type: "text", text: second }], false, undefined, addAnswer);
	assert.deepEqual(triggers(), [trigger]);
	const actions = [...document.querySelectorAll<HTMLButtonElement>("[data-answer-action]")];
	assert.equal(actions.length, 2);
	assert.equal(trigger!.nextElementSibling, actions[0]);
	assert.equal(document.querySelector('[data-part="3"] [data-answer-action]'), null);
	assert.equal(document.querySelector('[data-part="4"] [data-answer-action]'), actions[1]);
	await act(async () => { for (const action of actions) action.click(); });
	assert.deepEqual(added, [first, second]);
	assert.equal(trigger!.getAttribute("aria-expanded"), "false");
});

test("answer actions stay with their passages across visible step and question boundaries", async () => {
	const addAnswer = () => {};
	for (const [parts, boundary] of [
		[[reasoning("Thought"), step, { type: "text", text: "After divider" }], 1],
		[[reasoning("Thought"), { type: "tool-quiz" }, { type: "text", text: "After quiz" }], undefined],
	] as const) {
		await render([...parts], false, boundary, addAnswer);
		assert.equal(triggers()[0]!.nextElementSibling, null);
		assert.equal(document.querySelector("[data-answer-action]")?.parentElement?.getAttribute("data-part"), "2");
	}
});
