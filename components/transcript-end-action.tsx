"use client";

import { useEffect, useRef, type ReactNode } from "react";

const proseLine = "p, li, h1, h2, h3, h4, h5, h6";
const separateRow = "pre, table, figure, button, [role='button'], [hidden], [aria-hidden='true'], [data-streamdown='table'], [data-testid='math-display']";

/** Place the action beside the final rendered line only when its whole hit area fits. */
function placeEndAction(row: HTMLDivElement, previous: Element | null) {
	const button = row.firstElementChild;
	let prose = previous;
	while (prose && !prose.matches(separateRow) && !prose.matches(proseLine)) prose = prose.lastElementChild;
	let inline = false;
	if (button && previous && prose?.matches(proseLine)) {
		const range = row.ownerDocument.createRange();
		range.selectNodeContents(prose);
		const ink = Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0);
		const last = ink.reduce<DOMRect | null>((line, rect) => !line || line.bottom < rect.bottom ? rect : line, null);
		if (last) {
			const source = previous.getBoundingClientRect();
			const rowRight = row.getBoundingClientRect().right;
			const paddingRight = Number.parseFloat(getComputedStyle(previous).paddingRight) || 0;
			const edge = Math.min(rowRight, source.right - paddingRight);
			const size = button.getBoundingClientRect();
			const bottom = Math.min(source.bottom, (last.top + last.bottom + size.height) / 2);
			const top = bottom - size.height;
			const left = edge - size.width;
			inline = top >= source.top && left >= prose.getBoundingClientRect().left &&
				!ink.some(rect => rect.bottom > top && rect.top < bottom && rect.right > left - 6);
			if (inline) {
				row.style.setProperty("--lh-end-action-bottom", `${source.bottom - bottom}px`);
				row.style.setProperty("--lh-end-action-right", `${rowRight - edge}px`);
			}
		}
	}
	row.toggleAttribute("data-inline", inline);
}

export function TranscriptEndAction({ children }: { children: ReactNode }) {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const row = ref.current;
		const parent = row?.parentElement;
		if (!row || !parent) return;
		let source: Element | null = null;
		let frame = 0;
		let near = false;
		const measure = () => {
			if (!near || frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				if (source !== row.previousElementSibling) {
					if (source) resize.unobserve(source);
					source = row.previousElementSibling;
					changes.disconnect();
					changes.observe(parent, { childList: true });
					if (source) {
						resize.observe(source);
						changes.observe(source, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "aria-hidden", "data-state"] });
					}
				}
				placeEndAction(row, source);
			});
		};
		const resize = new ResizeObserver(measure);
		const changes = new MutationObserver(measure);
		const visibility = new IntersectionObserver(([entry]) => {
			near = entry?.isIntersecting ?? false;
			if (near) {
				changes.observe(parent, { childList: true });
				measure();
			} else {
				resize.disconnect();
				changes.disconnect();
				source = null;
				cancelAnimationFrame(frame);
				frame = 0;
			}
		}, { root: row.closest('[role="log"]'), rootMargin: "160px 0px" });
		visibility.observe(row);
		return () => {
			visibility.disconnect();
			resize.disconnect();
			changes.disconnect();
			cancelAnimationFrame(frame);
		};
	}, []);

	return <div ref={ref} data-session-find-exclude="" className="lh-transcript-end-action flex justify-end">{children}</div>;
}
