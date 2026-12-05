"use client";

import { useEffect, useRef, type ReactNode } from "react";

const proseLine = "p, li, h1, h2, h3, h4, h5, h6";
const separateRow = "pre, table, figure, button, [role='button'], [hidden], [aria-hidden='true'], [data-streamdown='table'], [data-testid='math-display']";
const closedDisclosure = "button[aria-expanded='false'][aria-controls]:not([hidden], [aria-hidden='true'])";
type Edge = "start" | "end";

function lineSlot(row: Element, source: Element | null, edge: Edge) {
	const button = row.firstElementChild;
	if (!source || !button) return null;
	const footer = source.lastElementChild;
	const inFooter = edge === "end" && footer?.matches("[data-plugin-question-footer]");
	let content = inFooter ? footer : source;
	while (content && !content.matches(separateRow) && !content.matches(proseLine)) {
		content = edge === "start" ? content.firstElementChild : content.lastElementChild;
	}
	if (!content || !content.matches(inFooter ? closedDisclosure : proseLine)) return null;
	const range = inFooter ? null : row.ownerDocument.createRange();
	range?.selectNodeContents(content);
	const ink = Array.from(range ? range.getClientRects() : content.getClientRects())
		.filter(rect => rect.width > 0 && rect.height > 0);
	const line = ink.reduce<DOMRect | null>((best, rect) =>
		!best || (edge === "start" ? rect.top < best.top : rect.bottom > best.bottom) ? rect : best, null);
	if (!line) return null;
	const bounds = source.getBoundingClientRect();
	const size = button.getBoundingClientRect();
	if (size.height > bounds.height) return null;
	const top = Math.max(bounds.top, Math.min(bounds.bottom - size.height, (line.top + line.bottom - size.height) / 2));
	const bottom = top + size.height;
	const rowRight = row.getBoundingClientRect().right;
	const paddingRight = Number.parseFloat(getComputedStyle(source).paddingRight) || 0;
	const right = Math.min(rowRight, bounds.right - paddingRight);
	let minLeft = ink.reduce((left, rect) =>
		rect.bottom > top && rect.top < bottom ? Math.max(left, rect.right + 6) : left,
		content.getBoundingClientRect().left);
	if (inFooter) {
		// A taller side button can reach into an adjacent footer row.
		for (let branch: Element | null = content; branch && branch !== source; branch = branch.parentElement) {
			for (let sibling = branch.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
				const rect = sibling.getBoundingClientRect();
				if (rect.width > 0 && rect.height > 0 && rect.bottom > top && rect.top < bottom) {
					minLeft = Math.max(minLeft, rect.right + 6);
				}
			}
		}
	}
	const offset = edge === "start" ? top - bounds.top : bounds.bottom - bottom;
	return { rowRight, right, minLeft, width: size.width, top, bottom, offset };
}

function placeLineAction(row: HTMLDivElement, source: Element | null, edge: Edge) {
	const slot = lineSlot(row, source, edge);
	let right = slot?.right ?? 0;
	if (slot && edge === "start") {
		const passage = row.parentElement;
		const endRow = passage?.nextElementSibling;
		// In a one-line answer both actions may use the same line. Give the
		// question the rightmost slot, then see whether the plus also fits.
		const end = endRow?.matches('[data-transcript-line-action="end"]') ? lineSlot(endRow, passage, "end") : null;
		if (end && end.right - end.width >= end.minLeft && end.top < slot.bottom && end.bottom > slot.top) {
			right = Math.min(right, end.right - end.width - 4);
		}
	}
	const inline = !!slot && right - slot.width >= slot.minLeft;
	if (inline) {
		row.style.setProperty("--lh-line-action-offset", `${slot.offset}px`);
		row.style.setProperty("--lh-line-action-right", `${slot.rowRight - right}px`);
	}
	row.toggleAttribute("data-inline", inline);
}

export function TranscriptLineAction({ children, edge }: { children: ReactNode; edge: Edge }) {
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
				const sibling = edge === "start" ? row.nextElementSibling : row.previousElementSibling;
				if (source !== sibling) {
					if (source) resize.unobserve(source);
					source = sibling;
					changes.disconnect();
					observeNeighbors();
					if (source) {
						resize.observe(source);
						changes.observe(source, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "aria-hidden", "aria-expanded", "data-state"] });
					}
				}
				placeLineAction(row, source, edge);
			});
		};
		const resize = new ResizeObserver(measure);
		const changes = new MutationObserver(measure);
		const observeNeighbors = () => {
			changes.observe(parent, { childList: true });
			if (edge === "start" && parent.parentElement) changes.observe(parent.parentElement, { childList: true });
		};
		const visibility = new IntersectionObserver(([entry]) => {
			near = entry?.isIntersecting ?? false;
			if (near) {
				observeNeighbors();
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
	}, [edge]);

	return <div ref={ref} data-session-find-exclude="" data-transcript-line-action={edge} className="flex justify-end">{children}</div>;
}
