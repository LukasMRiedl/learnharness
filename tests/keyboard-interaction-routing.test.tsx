import React, { act, useCallback, useRef, useState } from "react";
import assert from "node:assert/strict";
import { afterEach, it, type TestContext } from "node:test";
import { createRoot, type Root } from "react-dom/client";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { KeyboardShortcuts } from "../components/keyboard-shortcuts.tsx";
import { formatBinding } from "../src/core/keyboard.ts";
import { parseHTML } from "linkedom";
import {
	InteractionLayersProvider, useInteractionLayers, type InteractionLayersController,
} from "../components/interaction-layers.tsx";
import {
	claimPluginInputFocus, dispatchFocusedPluginShortcut,
	isInteractionScopeEligible, isInputShortcutScopeEligible,
} from "../components/plugin-input-focus.ts";
import { useFieldCycle } from "../components/field-cycle.ts";
import { useEnterSubmits } from "../components/enter-submits.ts";
import { useChainNavigation, chainRow } from "../components/chain-navigation.ts";
import { QuestionDock } from "../components/question-dock.tsx";
import { ReadingThinkingField } from "../components/reading-thinking.tsx";
import { SessionFind } from "../components/session-find.tsx";
import { CheatSheet, type CheatSheetHandle } from "../components/cheat-sheet.tsx";
import { Composer } from "../components/composer.tsx";
import { SessionViewOverlay } from "../components/session-view-overlay.tsx";
import { ownPluginQuestionKeys } from "../components/plugin-question-keys.ts";
import { installModalDom } from "./modal-dom.ts";

let root: Root | undefined;
let cleanup: (() => void) | undefined;
function fixture() {
	const dom = parseHTML("<html><head></head><body><div id='root'></div></body></html>");
	let focused: HTMLElement = dom.document.body;
	Object.defineProperty(dom.document, "activeElement", { configurable: true, get: () => focused });
	const proto = dom.window.HTMLElement.prototype;
	const originalFocus = proto.focus, originalBlur = proto.blur, originalScroll = proto.scrollIntoView;
	proto.focus = function () { focused = this; };
	proto.blur = function () { focused = dom.document.body; };
	proto.scrollIntoView = () => {};
	const style = (element: HTMLElement) => ({
		display: element.style.display || "block", visibility: element.style.visibility || "visible", opacity: element.style.opacity || "1",
		position: element.style.position || "static", overflow: element.style.overflow || "visible",
		paddingLeft: "0px", paddingRight: "0px", marginLeft: "0px", marginRight: "0px", borderLeftWidth: "0px", borderRightWidth: "0px",
	});
	const globals = {
		NodeFilter: { SHOW_ELEMENT: 1, FILTER_ACCEPT: 1, FILTER_SKIP: 3 }, getComputedStyle: style,
		React, window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement,
		Element: dom.window.Element, Node: dom.window.Node, MutationObserver: dom.window.MutationObserver,
		CustomEvent: dom.window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
	};
	const saved = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
	Object.assign(globalThis, globals);
	Object.assign(dom.window, { getComputedStyle: style, innerWidth: 1200 });
	cleanup = () => {
		proto.focus = originalFocus; proto.blur = originalBlur; proto.scrollIntoView = originalScroll;
		for (const [key, descriptor] of saved) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor);
			else Reflect.deleteProperty(globalThis, key);
		}
	};
	root = createRoot(document.querySelector("#root")!);
	let controller!: InteractionLayersController;
	function Probe() { controller = useInteractionLayers(); return null; }
	async function render(children: React.ReactNode, provided = true) {
		await act(async () => root!.render(provided ? <InteractionLayersProvider><Probe />{children}</InteractionLayersProvider> : children));
	}
	async function key(target: HTMLElement, key: string, extra: Record<string, unknown> = {}) {
		const event = new dom.window.Event("keydown", { bubbles: true, cancelable: true });
		Object.assign(event, { key, target, ...extra });
		await act(async () => {
			// linkedom lacks window capture: invoke the provider's exact step.
			controller?.captureKeyDown(event as unknown as KeyboardEvent);
			if (!event.cancelBubble) target.dispatchEvent(event);
		});
		return event;
	}
	function addLayer(id: string, kind: "modal" | "popup" | "view", element: HTMLElement, anchor?: HTMLElement, ownerId?: string) {
		return controller.register({ id, kind, rootRef: { current: element }, anchorRef: { current: anchor ?? null }, ownerId, onClose: () => "blocked" });
	}
	return { dom, render, key, addLayer, controller: () => controller, focus: () => focused };
}
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; cleanup?.(); cleanup = undefined; });
const get = (id: string) => document.querySelector<HTMLElement>(`[data-testid='${id}']`)!;
function stubProperty(test: TestContext, target: object, key: string, value: unknown) {
	const previous = Object.getOwnPropertyDescriptor(target, key);
	Object.defineProperty(target, key, { configurable: true, writable: true, value });
	test.after(() => {
		if (previous) Object.defineProperty(target, key, previous);
		else Reflect.deleteProperty(target, key);
	});
}
it("a floating cheat sheet permits focused chat submission and retains its own Escape", async () => {
	const f = fixture(); let sends = 0, closes = 0, cancels = 0;
	await f.render(<>
		<div data-testid="chat"><Composer busy={false} value="Draft message" onChange={() => {}}
			onSend={() => { if (isInteractionScopeEligible(get("chat"), f.controller())) sends++; }}
			onStop={() => {}} onEscape={() => { cancels++; }} canSend /></div>
		<SessionViewOverlay letterSheet label="Cheat sheet" title="Cheat sheet" testId="sheet" onClose={() => { closes++; }}>
			<div contentEditable suppressContentEditableWarning data-testid="sheet-editor" />
		</SessionViewOverlay>
		<div data-testid="blocking-surface" />
	</>);
	const editor = get("composer").querySelector<HTMLElement>("[data-file-path-input]")!;
	editor.focus();
	assert.equal((await f.key(editor, "Enter")).defaultPrevented, true);
	assert.equal(sends, 1);
	await f.key(editor, "Enter", { ctrlKey: true }); assert.equal(sends, 2);
	await f.key(editor, "Enter", { shiftKey: true }); assert.equal(sends, 2);
	get("sheet-editor").focus();
	assert.equal((await f.key(get("sheet-editor"), "Enter")).defaultPrevented, false);
	assert.equal(sends, 2);
	for (const kind of ["modal", "popup", "view"] as const) {
		const remove = f.addLayer(kind, kind, get("blocking-surface"));
		editor.focus(); await f.key(editor, "Enter"); assert.equal(sends, 2, kind); remove();
	}
	editor.focus();
	await f.key(editor, "Escape", { isComposing: true }); assert.equal(closes, 0);
	const escape = await f.key(editor, "Escape");
	f.controller().dispatchEscape(escape as unknown as KeyboardEvent);
	assert.equal(closes, 1);
	assert.equal(cancels, 0);
	assert.equal(sends, 2);
});

it("cheat sheet Enter stays local and underlying blocking layers still protect the chat", async () => {
	const f = fixture(); let sends = 0;
	function Scene({ sheet }: { sheet: boolean }) {
		const chat = useRef<HTMLDivElement>(null);
		useEnterSubmits(() => { sends++; }, chat);
		return <><div ref={chat} data-testid="chat" /><div data-testid="blocking-surface" />
			{sheet && <SessionViewOverlay letterSheet label="Cheat sheet" title="Cheat sheet" testId="sheet" onClose={() => {}}>
				<button data-testid="sheet-button">Edit</button><div contentEditable suppressContentEditableWarning data-testid="sheet-editor" />
			</SessionViewOverlay>}
		</>;
	}
	await f.render(<Scene sheet />);
	const release = ownPluginQuestionKeys({
		eligible: () => isInteractionScopeEligible(get("chat"), f.controller()),
		contains: target => get("chat").contains(target as Node), key: () => "pass", cycle: () => {},
		submit: () => { sends++; },
	});
	try {
		for (const id of ["sheet-button", "sheet-editor", "sheet-close"]) {
			for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
				assert.equal((await f.key(get(id), "Enter", modifier)).defaultPrevented, false);
				assert.equal(sends, 0);
			}
		}
	} finally { release(); }
	for (const id of ["sheet-button", "sheet-editor", "sheet-close"]) {
		get(id).focus();
		assert.equal((await f.key(get(id), "Enter")).defaultPrevented, false);
		assert.equal(sends, 0);
	}
	await f.key(document.body, "Enter"); assert.equal(sends, 1);
	for (const kind of ["modal", "popup", "view"] as const) {
		await f.render(<Scene sheet={false} />);
		const remove = f.addLayer(kind, kind, get("blocking-surface"));
		await f.render(<Scene sheet />);
		assert.equal(isInteractionScopeEligible(get("chat"), f.controller()), false, kind);
		await f.key(document.body, "Enter"); assert.equal(sends, 1, kind); remove();
	}
});

function Shortcuts() {
	const router = { bfcacheId: "keyboard-fixture", back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
	return <AppRouterContext.Provider value={router}><KeyboardShortcuts /></AppRouterContext.Provider>;
}

it("the session cheat sheet button and Mod+F search the sheet, and Escape closes one surface at a time", async (test) => {
	const f = fixture();
	const stub = stubProperty.bind(null, test);
	const restoreModalDom = installModalDom(f.dom);
	const originalCleanup = cleanup;
	cleanup = () => { restoreModalDom(); originalCleanup?.(); };
	stub(document, "oninput", null);
	stub(f.dom.window.HTMLInputElement.prototype, "select", () => {});
	stub(window, "getSelection", () => ({ anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0 }));
	const computedStyle = window.getComputedStyle;
	stub(window, "getComputedStyle", (element: Element) => {
		const style = computedStyle(element);
		return ["STRONG", "SPAN", "CODE"].includes(element.tagName) ? { ...style, display: "inline" } : style;
	});
	stub(globalThis, "ResizeObserver", class { observe() {} disconnect() {} });
	const highlights = new Map<string, Set<Range>>();
	stub(globalThis, "CSS", { highlights });
	stub(globalThis, "Highlight", class extends Set<Range> { priority = 0; });
	const markdown = "Initial **sheet** content.";
	const saved: string[] = [];
	test.mock.method(globalThis, "fetch", async (_url: RequestInfo | URL, request?: RequestInit) => {
		if (request?.method === "PUT") {
			saved.push(JSON.parse(String(request.body)).markdown);
			return new Response(null, { status: 204 });
		}
		return Response.json({ markdown });
	});
	function Scene() {
		const chat = useRef<HTMLDivElement>(null), scroll = useRef(null);
		const [sheet, setSheet] = useState(true);
		return <><Shortcuts /><SessionFind scopeRef={chat} scrollContextRef={scroll} shortcutEnabled={!sheet} />
			<div ref={chat} data-testid="chat" data-session-find-root="">Sheet content in the chat</div>
			{sheet && <CheatSheet chatId="sheet-test" title="Session" onClose={() => setSheet(false)} />}
		</>;
	}
	await f.render(<Scene />);
	const finder = () => document.querySelector<HTMLElement>('[data-testid="cheat-sheet-find"]');
	const chatFinder = () => document.querySelector<HTMLElement>('[data-testid="session-find"]');
	const button = document.querySelector<HTMLButtonElement>('button[aria-label="Find in cheat sheet"]')!;
	assert.equal(button.disabled, false);
	await act(async () => { button.focus(); button.click(); });
	assert.equal(document.activeElement, finder()?.querySelector("input"));
	assert.equal(chatFinder(), null);

	await f.key(document.activeElement as HTMLElement, "Escape");
	assert.equal(finder(), null);
	assert.equal(document.activeElement, button);
	assert.ok(get("cheat-sheet-popup"));

	await act(async () => { get("cheat-sheet-edit").click(); });
	const editor = get("cheat-sheet-editor") as HTMLTextAreaElement;
	const changed = "Edited **sheet** content while searching.\n\n```text\nsheet content\n```";
	await act(async () => {
		editor.focus();
		Object.getOwnPropertyDescriptor(f.dom.window.HTMLTextAreaElement.prototype, "value")!.set!.call(editor, changed);
		editor.dispatchEvent(new f.dom.window.Event("input", { bubbles: true }));
	});
	const findKey = () => f.key(document.activeElement as HTMLElement, "f", { code: "KeyF", ctrlKey: true });
	assert.equal((await findKey()).defaultPrevented, true);
	assert.ok(finder());
	assert.equal(chatFinder(), null);
	assert.equal(get("cheat-sheet-editor"), null);
	assert.match(get("cheat-sheet-view").textContent ?? "", /Edited sheet content while searching\./);
	assert.equal(document.activeElement, finder()?.querySelector("input"));

	const chatHighlights = new Set<Range>();
	highlights.set("lh-session-find", chatHighlights);
	const scroller = document.querySelector<HTMLElement>("[data-cheat-sheet-scroll]")!;
	const rect = () => ({ top: 16 });
	let jumps = 0;
	stub(scroller, "scrollTop", 0);
	stub(scroller, "scrollTo", () => { jumps++; });
	stub(scroller, "getBoundingClientRect", rect);
	stub(document, "createRange", () => ({
		setStart(node: Node, offset: number) { Object.assign(this, { startContainer: node, startOffset: offset }); },
		setEnd(node: Node, offset: number) { Object.assign(this, { endContainer: node, endOffset: offset }); },
		getBoundingClientRect: rect,
	}));
	const field = finder()!.querySelector("input")!;
	const type = async (query: string) => {
		// Linkedom omits the native implicit input type, and React resets it on update.
		field.type = "text";
		await act(async () => { field.focus(); });
		Object.getOwnPropertyDescriptor(f.dom.window.HTMLInputElement.prototype, "value")!.set!.call(field, query);
		await f.key(field, "a"); // React's input-event fallback for this fixture observes keydown.
	};
	const count = () => get("cheat-sheet-find-count").textContent;
	await type("sheet content");
	for (let i = 0; i < 30 && count() !== "1/2"; i++) await act(async () => new Promise(resolve => setTimeout(resolve, 5)));
	assert.equal(count(), "1/2", "the formatted paragraph and code match, but the chat does not");
	assert.equal(jumps, 1);
	assert.equal(highlights.get("lh-cheat-sheet-find")?.size, 2);
	const firstMatch = [...highlights.get("lh-cheat-sheet-find-active")!][0];
	await f.key(field, "Enter", { shiftKey: true });
	assert.equal(count(), "2/2");
	assert.notEqual([...highlights.get("lh-cheat-sheet-find-active")!][0], firstMatch);
	await f.key(field, "Enter");
	assert.equal(count(), "1/2");
	await type("");
	assert.equal(count(), "");
	assert.equal(highlights.has("lh-cheat-sheet-find"), false);
	assert.equal(highlights.has("lh-cheat-sheet-find-active"), false);
	assert.equal(highlights.get("lh-session-find"), chatHighlights);

	await f.key(get("chat"), "Escape");
	assert.equal(finder(), null);
	assert.ok(get("cheat-sheet-popup"));
	await f.key(get("chat"), "Escape");
	assert.equal(get("cheat-sheet-popup"), null);
	assert.deepEqual(saved, [changed]);
	get("chat").focus();
	assert.equal((await findKey()).defaultPrevented, true);
	assert.ok(chatFinder());
});

it("adding answers to an open cheat sheet updates the preview and saves alongside unsaved edits", async (test) => {
	const f = fixture();
	const restoreModalDom = installModalDom(f.dom);
	const originalCleanup = cleanup;
	cleanup = () => { restoreModalDom(); originalCleanup?.(); };
	stubProperty(test, window, "getSelection", () => ({ anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0 }));
	stubProperty(test, globalThis, "ResizeObserver", class { observe() {} disconnect() {} });

	const firstSave = Promise.withResolvers<void>();
	const writes: string[] = [];
	let stored = "Original notes.";
	test.mock.method(globalThis, "fetch", async (_url: RequestInfo | URL, request?: RequestInit) => {
		if (request?.method !== "PUT") return Response.json({ markdown: stored });
		const { markdown } = JSON.parse(String(request.body));
		writes.push(markdown);
		if (writes.length === 1) await firstSave.promise;
		stored = markdown;
		return new Response(null, { status: 204 });
	});

	const sheet = React.createRef<CheatSheetHandle>();
	await f.render(<CheatSheet ref={sheet} chatId="sheet-test" title="Session" onClose={() => {}} />);
	const scroller = document.querySelector<HTMLElement>("[data-cheat-sheet-scroll]")!;
	Object.defineProperties(scroller, {
		scrollTop: { value: 0, writable: true },
		scrollHeight: { value: 500 },
		clientHeight: { value: 100 },
	});
	let firstAddition!: Promise<void>;
	await act(async () => { firstAddition = sheet.current!.append("First answer."); });
	const first = "Original notes.\n\n---\n\nFirst answer.\n";
	assert.match(get("cheat-sheet-view").textContent ?? "", /First answer\./);
	for (let i = 0; i < 30 && scroller.scrollTop < 398; i++) await act(async () => new Promise(resolve => setTimeout(resolve, 5)));
	assert.ok(scroller.scrollTop >= 398, "reveals the addition when scrolled up");
	assert.deepEqual(writes, [first]);

	await act(async () => { get("cheat-sheet-edit").click(); });
	const editor = get("cheat-sheet-editor") as HTMLTextAreaElement;
	const edited = first.replace("Original notes.", "Edited notes.");
	await act(async () => {
		editor.focus();
		Object.getOwnPropertyDescriptor(f.dom.window.HTMLTextAreaElement.prototype, "value")!.set!.call(editor, edited);
		editor.dispatchEvent(new f.dom.window.Event("input", { bubbles: true }));
	});
	await f.key(editor, "a"); // React's input-event fallback for linkedom.
	assert.equal(get("cheat-sheet-save").textContent, "Unsaved");
	let secondAddition!: Promise<void>;
	await act(async () => { secondAddition = sheet.current!.append("Second answer."); });
	const final = `${edited.trimEnd()}\n\n---\n\nSecond answer.\n`;
	assert.equal(editor.value, final);
	assert.deepEqual(writes, [first], "waits for the first PUT before starting the second");
	await act(async () => {
		firstSave.resolve();
		await Promise.all([firstAddition, secondAddition]);
	});
	assert.equal(get("cheat-sheet-save").textContent, "Saved");
	assert.deepEqual(writes, [first, final]);
	assert.equal(stored, final);
});

it("one Escape closes only the cheat sheet's original owner and cannot reach abort fallback until the next event", async () => {
	const f = fixture(); let aborts = 0;
	await f.render(<Shortcuts />);
	const onAbort = () => { aborts++; }; window.addEventListener("lh:kbd-abort-turn", onAbort);
	try {
		await f.key(document.body, "?", { code: "Slash" });
		assert.ok(get("cheat-sheet"));
		const heading = document.querySelector<HTMLElement>("[role='heading']")!;
		assert.ok(heading); assert.equal(document.querySelector("[role='dialog']")?.getAttribute("aria-labelledby"), heading.id);
		await f.key(heading, "Escape");
		assert.equal(document.querySelector("[data-testid='cheat-sheet']"), null);
		assert.equal(aborts, 0, "closing the top layer never aborts the turn underneath");
		await f.key(document.body, "Escape"); assert.equal(aborts, 1);
	} finally { window.removeEventListener("lh:kbd-abort-turn", onAbort); }
});

it("the cheat sheet lists Toggle all Why on its key and an unbound core action as Unbound", async () => {
	const f = fixture();
	await f.render(<Shortcuts />);
	await f.key(document.body, "?", { code: "Slash" });
	const keyFor = (label: string) => [...document.querySelectorAll("[data-testid='cheat-sheet'] div")]
		.find(row => row.firstElementChild?.textContent === label)?.querySelector("kbd")?.textContent;
	assert.equal(keyFor("Toggle all Why"), formatBinding("mod+y"));
	assert.equal(keyFor("Toggle all agent thinking"), "Unbound");
});

it("Shift+Tab resolves a portaled plugin origin, while rebinding still receives and claims prevented Tab", async () => {
	const f = fixture(); let thinking = 0, candidates = 0, fields = 0;
	await f.render(<><Shortcuts /><div data-testid="plugin"><button data-testid="anchor" /></div><div data-testid="popup"><input data-testid="search" onKeyDown={event => {
		if (event.key === "Tab" && !event.shiftKey) { candidates++; event.stopPropagation(); }
	}} /></div></>);
	const off = claimPluginInputFocus(get("plugin"), { cycleThinking: () => { thinking++; } });
	const remove = f.addLayer("popup", "popup", get("popup"), get("anchor"));
	const onFields = () => { fields++; }; window.addEventListener("lh:kbd-cycle-fields", onFields);
	try {
		get("search").focus();
		const shiftTab = await f.key(get("search"), "Tab", { shiftKey: true });
		assert.equal(shiftTab.defaultPrevented, true); assert.equal(thinking, 1); assert.equal(f.focus(), get("search"));
		const tab = await f.key(get("search"), "Tab");
		assert.equal(tab.defaultPrevented, true); assert.equal(candidates, 1); assert.equal(fields, 0);
	} finally { window.removeEventListener("lh:kbd-cycle-fields", onFields); off(); remove(); }
});

it("field cycling skips hidden, disabled and modal/popup/view-covered fields, while eligible explicit cycling wraps", async () => {
	const f = fixture();
	function Fields() {
		useFieldCycle(useCallback(() => [...document.querySelectorAll<HTMLElement>("[data-cycle]")], []));
		return <><input data-cycle data-testid="first" /><input data-cycle hidden /><input data-cycle disabled />
			<div style={{ display: "none" }}><input data-cycle /></div><input data-cycle data-testid="last" />
			<div data-testid="surface"><input data-cycle data-testid="foreground" /></div></>;
	}
	await f.render(<Fields />);
	const cycle = async () => act(async () => { window.dispatchEvent(new CustomEvent("lh:kbd-cycle-fields")); });
	await cycle(); assert.equal(f.focus(), get("first"));
	await cycle(); assert.equal(f.focus(), get("last"));
	for (const kind of ["modal", "popup", "view"] as const) {
		const remove = f.addLayer(kind, kind, get("surface"));
		get("first").focus(); await cycle(); assert.equal(f.focus(), get("foreground"), `${kind} owns the field cycle`);
		await cycle(); assert.equal(f.focus(), get("foreground"), "never wraps into covered fields"); remove();
	}
});

it("global Enter submits only its eligible owner and never repeats an already-handled Enter", async () => {
	const f = fixture(); let background = 0, foreground = 0;
	function Submits() {
		const back = useRef<HTMLDivElement>(null), front = useRef<HTMLDivElement>(null);
		useEnterSubmits(() => { background++; }, back); useEnterSubmits(() => { foreground++; }, front);
		return <><div ref={back} data-testid="back" /><div ref={front} data-testid="front" /></>;
	}
	await f.render(<Submits />);
	const remove = f.addLayer("modal", "modal", get("front"));
	await f.key(document.body, "Enter"); assert.equal(background, 0); assert.equal(foreground, 1);
	const event = new f.dom.window.Event("keydown", { bubbles: true, cancelable: true }); Object.assign(event, { key: "Enter" }); event.preventDefault();
	await act(async () => { document.body.dispatchEvent(event); }); assert.equal(foreground, 1);
	remove();
});

it("portaled plugin popup retains only its own model/thinking input profile, never background fields or dictation", async () => {
	const f = fixture();
	await f.render(<><div data-testid="core" tabIndex={-1} /><div data-testid="plugin"><button data-testid="anchor" /></div><div data-testid="popup"><input data-testid="search" /></div></>);
	let core = 0, plugin = 0, dictation = 0;
	const offCore = claimPluginInputFocus(get("core"), { cycleThinking: () => { core++; } });
	const offPlugin = claimPluginInputFocus(get("plugin"), { cycleThinking: () => { plugin++; }, cycleModel: () => { plugin++; }, toggleDictation: () => { dictation++; } });
	const remove = f.addLayer("popup", "popup", get("popup"), get("anchor"));
	try {
		get("search").focus();
		assert.equal(isInteractionScopeEligible(get("plugin"), f.controller()), false);
		assert.equal(isInputShortcutScopeEligible(get("plugin"), f.controller()), true);
		assert.equal(isInputShortcutScopeEligible(get("core"), f.controller()), false);
		assert.equal(dispatchFocusedPluginShortcut("cycle-thinking", f.controller()), true);
		assert.equal(dispatchFocusedPluginShortcut("open-model-picker", f.controller()), true);
		assert.equal(dispatchFocusedPluginShortcut("toggle-dictation", f.controller()), false);
		assert.deepEqual([core, plugin, dictation], [0, 2, 0]);
		get("core").focus(); assert.equal(dispatchFocusedPluginShortcut("cycle-thinking", f.controller()), true);
		assert.deepEqual([core, plugin], [0, 3], "covered DOM focus cannot select a background profile");
	} finally { offCore(); offPlugin(); remove(); }
});

it("question's visible plain-Tab row/thinking cycle survives native Tab prevention, but does nothing behind a modal", async () => {
	const f = fixture();
	await f.render(<><QuestionDock toolName="quiz" toolCallId="q" input={{ question: "Pick", options: [{ label: "Yes", value: "yes" }, { label: "No", value: "no" }], correctAnswer: "yes", explanation: "Yes" }} expanded onExpand={() => {}} onSubmit={() => {}} dictationClaim={false} /><div data-testid="modal" tabIndex={-1} /></>);
	const first = await f.key(document.body, "Tab"); assert.equal(first.defaultPrevented, true);
	assert.ok(f.focus().closest("[data-kbdrow]"));
	await f.key(f.focus(), "Tab"); assert.ok(f.focus().closest("[data-testid='thinking-field']"));
	const remove = f.addLayer("modal", "modal", get("modal")); get("modal").focus();
	await f.key(get("modal"), "Tab"); assert.equal(f.focus(), get("modal"));
	remove();
});

it("ReadingThinking intentionally claims Escape even with no callback, without closing its containing modal", async () => {
	const f = fixture();
	await f.render(<div data-testid="modal"><ReadingThinkingField value="" revision={0} onChange={() => {}} claim={false} /></div>);
	let closes = 0;
	f.controller().register({ id: "modal", kind: "modal", rootRef: { current: get("modal") }, onClose: () => { closes++; return "blocked"; } });
	const field = document.querySelector<HTMLElement>("[data-file-path-input]")!;
	const event = await f.key(field, "Escape"); assert.equal(event.defaultPrevented, true); assert.equal(closes, 0);
	assert.equal(f.controller().isEscapeOwned(event as unknown as KeyboardEvent), true);
});

it("Chains Find/arrows work inside its OWN modal and are blocked by a child modal", async () => {
	const f = fixture();
	function Chains() {
		const rootRef = useRef<HTMLDivElement>(null), searchRef = useRef<HTMLInputElement>(null);
		useChainNavigation(rootRef, searchRef, true);
		return <div data-testid="modal" role="dialog"><div ref={rootRef} data-testid="chains" tabIndex={-1}><input ref={searchRef} data-testid="search" />
			<div {...chainRow(["row"], 0)} data-testid="row">Row</div></div></div>;
	}
	await f.render(<><Chains /><div data-testid="child" /></>);
	const remove = f.addLayer("modal", "modal", get("modal"));
	let selects = 0; (get("search") as HTMLInputElement).select = () => { selects++; };
	await act(async () => { window.dispatchEvent(new CustomEvent("lh:kbd-find")); });
	assert.equal(f.focus(), get("search")); assert.equal(selects, 1);
	await f.key(get("search"), "ArrowDown"); assert.equal(f.focus(), get("row"));
	const removeChild = f.addLayer("child", "modal", get("child")); get("child").focus();
	await act(async () => { window.dispatchEvent(new CustomEvent("lh:kbd-find")); });
	assert.equal(f.focus(), get("child")); assert.equal(selects, 1);
	removeChild(); remove();
});

it("Session Find cannot open behind a content view, modal or popup", async () => {
	const f = fixture();
	function Find() {
		const scope = useRef<HTMLDivElement>(null), scroll = useRef(null);
		return <><SessionFind scopeRef={scope} scrollContextRef={scroll} /><div ref={scope} data-testid="session" /><div data-testid="surface" /></>;
	}
	await f.render(<Find />);
	for (const kind of ["view", "modal", "popup"] as const) {
		const remove = f.addLayer(kind, kind, get("surface"));
		await act(async () => { window.dispatchEvent(new CustomEvent("lh:kbd-find")); });
		assert.equal(document.querySelector("[data-testid='session-find']"), null, kind); remove();
	}
});

it("legacy unprovided scopes ignore their containing dialog, but reject hidden fields and unrelated foreground layers", async () => {
	const f = fixture(); await f.render(<div role="dialog"><input data-testid="own" /></div>, false);
	assert.equal(isInteractionScopeEligible(get("own")), true);
	const modal = document.createElement("div"); modal.setAttribute("role", "dialog"); document.body.append(modal);
	assert.equal(isInteractionScopeEligible(get("own")), false);
	modal.hidden = true; assert.equal(isInteractionScopeEligible(get("own")), true);
	get("own").hidden = true; assert.equal(isInteractionScopeEligible(get("own")), false);
});
