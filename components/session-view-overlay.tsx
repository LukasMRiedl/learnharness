"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { XIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { InteractionLayerOwner, useInteractionLayer, type CloseOutcome } from "@/components/interaction-layers";
import { observeSideThreadPlacement, placeSideThread, type SideThreadPlacement } from "@/components/side-thread-float";

export function SessionViewOverlay({ label, title, testId, onClose, children, floating = false }: {
	label: string;
	title: ReactNode;
	testId: string;
	onClose: () => CloseOutcome | void;
	children: ReactNode;
	floating?: boolean;
}) {
	const rootRef = useRef<HTMLDivElement>(null);
	const layer = useInteractionLayer({
		kind: "view", enabled: true, rootRef,
		onClose: () => onClose() ?? "closed",
	});
	const [placement, setPlacement] = useState<SideThreadPlacement | null>(null);
	useLayoutEffect(() => {
		if (!floating) return;
		return observeSideThreadPlacement(rootRef.current, (viewport, headerBottom) => {
			setPlacement(placeSideThread(viewport, headerBottom));
		});
	}, [floating]);

	return <InteractionLayerOwner.Provider value={layer.id}>
		<div
			ref={rootRef}
			data-testid={testId}
			className={floating
				? "lh-no-drag pointer-events-auto fixed flex flex-col overflow-hidden rounded-xl border bg-background/95 p-3 shadow-xl backdrop-blur-[18px]"
				: "lh-plan-popup pointer-events-auto absolute inset-0 z-40 flex flex-col bg-background/80 p-4 backdrop-blur-sm"}
			style={{
				zIndex: 100 + layer.order,
				...(floating && (placement ? { ...placement.style, maxHeight: placement.maxHeight } : { visibility: "hidden" })),
			}}
			role="region"
			aria-label={label}
			onClick={event => { if (!floating && event.target === event.currentTarget) onClose(); }}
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
