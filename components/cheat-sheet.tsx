"use client";

/**
 * CHEAT SHEET (owner, 2026-11-26): a session's own markdown sheet, built
 * from the teacher's answers ("+" / "Add to cheat sheet") and edited by
 * hand. Rendered like the chat's messages; Edit switches to plain markdown (autosaved).
 * Exports: PDF (light, desktop app), Word, Markdown, plain text.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Download, NotebookPen, SearchIcon } from "lucide-react";
import { useStickToBottom } from "use-stick-to-bottom";
import { MessageResponse } from "@/components/ai-elements/message";
import { SessionViewOverlay } from "@/components/session-view-overlay";
import { SessionFind } from "@/components/session-find";
import type { SessionScrollContext } from "@/components/session-navigation";
import { Button } from "@/components/ui/button";
import { appendToCheatSheet, cheatSheetFileName, MAX_CHEATSHEET_BYTES } from "@/src/core";

type SaveState = "saved" | "saving" | "unsaved" | "error";
type SaveResult = { ok: true } | { ok: false; error: string };
export type CheatSheetHandle = { append(addition: string): Promise<void> };
const EXPORTS = [
	{ id: "pdf", label: "PDF" },
	{ id: "docx", label: "Word (.docx)" },
	{ id: "md", label: "Markdown (.md)" },
	{ id: "txt", label: "Plain text (.txt)" },
] as const;

export function CheatSheet({ chatId, title, onClose, ref }: { chatId: string; title: string; onClose: () => void; ref?: Ref<CheatSheetHandle> }) {
	const api = `/api/chats/${encodeURIComponent(chatId)}/cheatsheet`;
	const [markdown, setMarkdown] = useState<string | null>(null);
	const [editing, setEditing] = useState(false);
	const [findOpen, setFindOpen] = useState(false);
	const [save, setSave] = useState<SaveState>("saved");
	const [error, setError] = useState("");
	const [exportOpen, setExportOpen] = useState(false);
	const [notice, setNotice] = useState("");
	const latest = useRef("");
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pendingSave = useRef<Promise<SaveResult> | null>(null);
	const closing = useRef(false);
	const revealAddition = useRef(false);

	useEffect(() => {
		let live = true;
		fetch(api, { cache: "no-store" }).then(async res => {
			const body = await res.json() as { markdown?: string; error?: string };
			if (!res.ok) throw new Error(body.error ?? `Could not open the cheat sheet (${res.status})`);
			if (live) { latest.current = body.markdown ?? ""; setMarkdown(body.markdown ?? ""); }
		}).catch(err => { if (live) setError((err as Error).message); });
		return () => { live = false; };
	}, [api]);

	const flush = useCallback(() => {
		if (timer.current) { clearTimeout(timer.current); timer.current = null; }
		const markdown = latest.current;
		setSave("saving");
		const write = (pendingSave.current ?? Promise.resolve()).then(async (): Promise<SaveResult> => {
			try {
				const res = await fetch(api, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ markdown }) });
				if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Save failed (${res.status})`);
				if (markdown === latest.current) { setSave("saved"); setError(""); }
				return { ok: true };
			} catch (err) {
				const error = err instanceof Error ? err.message : "Could not save the cheat sheet";
				setSave("error"); setError(error);
				return { ok: false, error };
			}
		});
		pendingSave.current = write;
		void write.then(() => { if (pendingSave.current === write) pendingSave.current = null; });
		return write;
	}, [api]);
	const loaded = markdown !== null;
	useImperativeHandle(ref, () => ({
		async append(addition) {
			if (closing.current) throw new Error("The cheat sheet is closing. Try adding it again after it closes.");
			if (!loaded) throw new Error(error || "The cheat sheet is still opening. Try adding it again once it opens.");
			if (!addition.trim()) throw new Error("Nothing to add");
			const next = appendToCheatSheet(latest.current, addition);
			if (new TextEncoder().encode(next).byteLength > MAX_CHEATSHEET_BYTES) throw new Error("This cheat sheet is too large (over 2 MB).");
			latest.current = next;
			revealAddition.current = true;
			setMarkdown(next);
			const result = await flush();
			if (!result.ok) throw new Error(`The addition is in the open cheat sheet. ${result.error}`);
		},
	}), [error, flush, loaded]);
	// Leaving with unsaved edits still saves them.
	useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void fetch(api, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ markdown: latest.current }), keepalive: true }); } }, [api]);

	const edit = (next: string) => {
		if (closing.current) return;
		latest.current = next; setMarkdown(next); setSave("unsaved");
		if (timer.current) clearTimeout(timer.current);
		timer.current = setTimeout(() => void flush(), 800);
	};

	const close = () => {
		if (closing.current) return "pending";
		const saving = timer.current || (markdown !== null && save === "error") ? flush() : pendingSave.current;
		closing.current = true;
		if (!saving) { onClose(); return "closed"; }
		void saving.then(saved => {
			if (saved.ok) onClose();
			else closing.current = false;
		});
		return "pending";
	};

	const exportAs = async (format: (typeof EXPORTS)[number]["id"]) => {
		setExportOpen(false); setNotice("");
		if (save !== "saved") await flush();
		if (format !== "pdf") { window.location.href = `${api}?export=${format}`; return; }
		const html = await (await fetch(`${api}?export=html`, { cache: "no-store" })).text();
		if (window.lh?.saveCheatSheetPdf) {
			try {
				const result = await window.lh.saveCheatSheetPdf(html, cheatSheetFileName(title, "pdf"));
				if (result.saved) setNotice(`Saved ${result.path ?? "the PDF"}`);
			} catch (err) { setError((err as Error).message); }
			return;
		}
		// Browser: print the same light page ("Save as PDF" in the print dialog).
		const win = window.open("", "_blank");
		if (!win) { setError("Allow pop-ups to export a PDF."); return; }
		win.document.open(); win.document.write(html); win.document.close();
		win.focus(); win.print();
	};

	// Switching Edit/view keeps your place: the same relative position in the
	// sheet, since the rendered and plain heights differ.
	const { scrollRef, contentRef, scrollToBottom, stopScroll } = useStickToBottom({ initial: "instant", resize: "instant" });
	const scrollContextRef = useRef<SessionScrollContext | null>(null);
	scrollContextRef.current = { scrollRef, stopScroll };
	const place = useRef<number | null>(null);
	const keepPlace = useCallback(() => {
		scrollContextRef.current?.stopScroll();
		const el = scrollRef.current;
		if (!el) return;
		const room = el.scrollHeight - el.clientHeight;
		place.current = room > 0 ? el.scrollTop / room : 0;
	}, [scrollRef]);
	useLayoutEffect(() => {
		const el = scrollRef.current, ratio = place.current;
		if (!el || ratio === null) return;
		place.current = null;
		el.scrollTop = ratio * (el.scrollHeight - el.clientHeight);
	}, [editing, findOpen]);
	useLayoutEffect(() => {
		if (!revealAddition.current) return;
		revealAddition.current = false;
		void scrollToBottom("instant");
	}, [markdown, scrollToBottom]);
	const changeFindOpen = useCallback((open: boolean) => {
		setFindOpen(open);
		if (open) { keepPlace(); setEditing(false); }
	}, [keepPlace]);

	const saveLabel = save === "saving" ? "Saving…" : save === "unsaved" ? "Unsaved" : save === "error" ? "Not saved" : "Saved";
	return <SessionViewOverlay letterSheet label="Cheat sheet" testId="cheat-sheet-popup" onClose={reason => {
		if (reason === "escape" && findOpen) { setFindOpen(false); return "handled-without-close"; }
		return close();
	}} title={<>
		<div className="flex min-w-0 flex-1 items-center gap-2">
			<NotebookPen aria-hidden="true" className="size-4 shrink-0 text-muted-foreground max-sm:hidden" />
			<h1 className="lh-plan-title min-w-0 truncate font-ui font-medium">Cheat sheet</h1>
		</div>
		<div className="lh-no-drag flex shrink-0 items-center gap-2">
				{markdown !== null && <span data-testid="cheat-sheet-save" className="font-ui text-xs text-muted-foreground max-sm:sr-only">{saveLabel}</span>}
				<Button type="button" variant={findOpen ? "default" : "outline"} size="sm" aria-label="Find in cheat sheet" aria-expanded={findOpen} disabled={markdown === null}
					onClick={() => changeFindOpen(!findOpen)}><SearchIcon aria-hidden="true" className="size-3.5" /></Button>
				<Button type="button" variant={editing ? "default" : "outline"} size="sm" data-testid="cheat-sheet-edit" disabled={markdown === null}
					onClick={() => { if (editing) void flush(); setFindOpen(false); keepPlace(); setEditing(!editing); }}>{editing ? "Done" : "Edit"}</Button>
				<div className="relative">
					<Button type="button" variant="outline" size="sm" data-testid="cheat-sheet-export" disabled={!markdown?.trim()} aria-expanded={exportOpen} onClick={() => setExportOpen(!exportOpen)}>
						<Download aria-hidden="true" className="size-3.5" />Export
					</Button>
					{exportOpen && <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-44 rounded-md border bg-popover p-1 shadow-md">
						{EXPORTS.map(item => <button key={item.id} type="button" role="menuitem" data-testid={`cheat-sheet-export-${item.id}`}
							className="block w-full rounded-sm px-2 py-1.5 text-left font-ui text-xs hover:bg-accent" onClick={() => void exportAs(item.id)}>{item.label}</button>)}
					</div>}
				</div>
		</div>
	</>}>
		<SessionFind scopeRef={scrollRef} scrollContextRef={scrollContextRef} cheatSheet={{ open: findOpen, onOpenChange: changeFindOpen }} />
		{(error || notice) && <p role={error ? "alert" : "status"} className={`lh-transcript-column mx-auto w-full px-6 pt-3 text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}>{error || notice}</p>}
		<div ref={scrollRef} data-cheat-sheet-scroll="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
			<div ref={contentRef} className="px-1 py-2">
				{markdown === null ? (!error && <p className="text-sm text-muted-foreground">Opening…</p>)
					: editing ? <MarkdownSource value={markdown} onChange={edit} />
					: markdown.trim() ? <div data-testid="cheat-sheet-view" data-session-find-root=""><MessageResponse>{markdown}</MessageResponse></div>
						: <div data-testid="cheat-sheet-empty" className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
							This cheat sheet is empty. Add a teacher answer with the <strong>+</strong> next to it in the session, or select part of an answer and choose <strong>Add to cheat sheet</strong>. You can also click <strong>Edit</strong> and write your own.
						</div>}
			</div>
		</div>
	</SessionViewOverlay>;
}

/** Edit mode (owner, 2026-11-26): the same page and column, no box: only
 *  the text turns into its plain markdown. Grows with its content, so the
 *  page scrolls exactly like the rendered view. */
function MarkdownSource({ value, onChange }: { value: string; onChange: (next: string) => void }) {
	const ref = useRef<HTMLTextAreaElement>(null);
	// Re-fit to the text WITHOUT moving the page (owner, 2026-11-26): the
	// wrapper holds the old height while the box re-measures, and the
	// scroll position is put back in the same frame.
	useLayoutEffect(() => {
		const el = ref.current, holder = el?.parentElement;
		if (!el || !holder) return;
		const scroller = holder.closest<HTMLElement>("[data-cheat-sheet-scroll]");
		const top = scroller?.scrollTop ?? 0;
		holder.style.minHeight = `${el.offsetHeight}px`;
		el.style.height = "0px";
		el.style.height = `${el.scrollHeight}px`;
		holder.style.minHeight = "";
		if (scroller && scroller.scrollTop !== top) scroller.scrollTop = top;
	}, [value]);
	return <div><textarea ref={ref} data-testid="cheat-sheet-editor" aria-label="Cheat sheet markdown" value={value} spellCheck={false}
		onChange={e => onChange(e.currentTarget.value)}
		className="block w-full resize-none overflow-hidden border-0 bg-transparent p-0 font-prose text-(length:--lh-prose-size) leading-relaxed text-foreground outline-none" /></div>;
}
