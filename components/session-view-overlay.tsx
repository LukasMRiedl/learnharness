"use client";

import { useRef, type ReactNode } from "react";
import { XIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { InteractionLayerOwner, useInteractionLayer, type CloseOutcome } from "@/components/interaction-layers";

export function SessionViewOverlay({ label, title, testId, onClose, children }: {
	label: string;
	title: ReactNode;
	testId: string;
	onClose: () => CloseOutcome | void;
	children: ReactNode;
}) {
	const rootRef = useRef<HTMLDivElement>(null);
	const layer = useInteractionLayer({
		kind: "view", enabled: true, rootRef,
		onClose: () => onClose() ?? "closed",
	});

	return <InteractionLayerOwner.Provider value={layer.id}>
		<div
			ref={rootRef}
			data-testid={testId}
			className="lh-plan-popup pointer-events-auto absolute inset-0 z-40 flex flex-col bg-background/80 p-4 backdrop-blur-sm"
			style={{ zIndex: 100 + layer.order }}
			role="region"
			aria-label={label}
			onClick={event => { if (event.target === event.currentTarget) onClose(); }}
		>
			<div className="mb-2 flex items-center gap-2">
				{title}
				<Hint label="Close" binding="escape" side="left">
					<button type="button" onClick={onClose} aria-label="Close" data-testid={`${testId}-close`}
						className="ml-auto shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
						<XIcon className="size-4" />
					</button>
				</Hint>
			</div>
			{children}
		</div>
	</InteractionLayerOwner.Provider>;
}
