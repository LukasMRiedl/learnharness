"use client";

import { useRef, type ReactNode, type RefObject } from "react";
import { XIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { InteractionLayerOwner, useInteractionLayer, type CloseOutcome, type CloseReason } from "@/components/interaction-layers";

export function SessionViewOverlay({ label, title, testId, onClose, children, surfaceRef, fullscreen = false, letterSheet = false }: {
	label: string;
	title: ReactNode;
	testId: string;
	onClose: (reason: CloseReason) => CloseOutcome | void;
	children: ReactNode;
	surfaceRef?: RefObject<HTMLDivElement | null>;
	fullscreen?: boolean;
	letterSheet?: boolean;
}) {
	const ownRef = useRef<HTMLDivElement>(null);
	const rootRef = surfaceRef ?? ownRef;
	const layer = useInteractionLayer({
		kind: letterSheet ? "panel" : "view", enabled: true, rootRef,
		onClose: reason => onClose(reason) ?? "closed",
	});

	return <InteractionLayerOwner.Provider value={layer.id}>
		<div
			ref={rootRef}
			data-testid={testId}
			className={letterSheet
				? "lh-cheat-sheet-float lh-no-drag pointer-events-auto fixed flex min-h-0 flex-col overflow-hidden rounded-xl border bg-background/95 p-3 shadow-xl backdrop-blur-[18px]"
				: "lh-plan-popup pointer-events-auto absolute inset-0 z-40 flex flex-col bg-background/80 p-4 backdrop-blur-sm"}
			style={{ zIndex: 100 + layer.order }}
			role="region"
			aria-label={label}
			onKeyDown={event => {
				// Sheet controls keep native Enter without submitting the chat below.
				if (letterSheet && event.key === "Enter") event.stopPropagation();
			}}
			onClick={event => {
				if (!letterSheet && !fullscreen && event.target === event.currentTarget) onClose("backdrop");
			}}
		>
			<div className="mb-2 flex items-center gap-2">
				{title}
				<Hint label="Close" binding={fullscreen ? undefined : "escape"} side="left">
					<button type="button" onClick={() => onClose("action")} aria-label="Close" data-testid={`${testId}-close`}
						className="ml-auto shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
						<XIcon className="size-4" />
					</button>
				</Hint>
			</div>
			{children}
		</div>
	</InteractionLayerOwner.Provider>;
}
