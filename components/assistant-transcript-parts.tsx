import type { ReactNode } from "react";
import type { LhViewPart } from "@/src/core";
import { Reasoning, ReasoningContent, ReasoningText, ReasoningTrigger } from "@/components/ai-elements/reasoning";
import { artifactRenderers } from "@/components/artifacts";
import { ToolCallCard } from "@/components/artifacts/tool-call-card";
import { ToolPartRenderer } from "@/components/plugin-renderers";

function isThinkingPart(part: LhViewPart): boolean {
	return part.type === "reasoning" || (
		part.type.startsWith("tool-") && !part.pluginQuestion && !part.pluginProblem &&
		artifactRenderers[part.type.slice("tool-".length)] === ToolCallCard
	);
}

export function AssistantTranscriptParts({ parts, isStreaming, hasStepBoundary, renderPart, renderAnswerAction }: {
	parts: readonly LhViewPart[];
	isStreaming: boolean;
	hasStepBoundary: (index: number) => boolean;
	renderPart: (part: LhViewPart, index: number, answerAction?: ReactNode) => ReactNode;
	renderAnswerAction?: (text: string) => ReactNode;
}) {
	const answerActionFor = (part: LhViewPart) => {
		if (part.type === "text" && part.state !== "streaming" && part.text?.trim()) {
			return renderAnswerAction?.(part.text);
		}
	};
	let lastThinkingIndex = -1;
	let thinkingActionIndex = -1;
	return parts.map((part, index) => {
		if (index <= lastThinkingIndex) return null;
		if (!isThinkingPart(part)) {
			const answerAction = index === thinkingActionIndex ? undefined : answerActionFor(part);
			return renderPart(part, index, answerAction);
		}

		// Provider step markers can sit between a tool call and the next
		// thought. Phase dividers and side questions keep their own positions.
		const steps: ReactNode[] = [];
		let nextIndex = index;
		for (; nextIndex < parts.length; nextIndex++) {
			const next = parts[nextIndex]!;
			if (next.type === "step-start" && !hasStepBoundary(nextIndex)) continue;
			if (!isThinkingPart(next)) break;
			lastThinkingIndex = nextIndex;
			steps.push(next.type === "reasoning"
				? <ReasoningText key={nextIndex}>{next.text ?? ""}</ReasoningText>
				: <ToolPartRenderer key={nextIndex} part={next} />);
		}

		const next = parts[nextIndex];
		const answerAction = next && !hasStepBoundary(nextIndex) ? answerActionFor(next) : undefined;
		if (answerAction) thinkingActionIndex = nextIndex;

		return (
			<Reasoning key={`thinking-${index}`} isStreaming={isStreaming && lastThinkingIndex === parts.length - 1} className="mb-2">
				<div className="flex items-center gap-2">
					<ReasoningTrigger className="min-w-0 flex-1" />
					{answerAction}
				</div>
				<ReasoningContent>{steps}</ReasoningContent>
			</Reasoning>
		);
	});
}
