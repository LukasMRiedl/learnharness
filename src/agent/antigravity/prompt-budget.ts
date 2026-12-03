import type { AcpPromptBlock } from "./acp-client.ts";

// agy 1.5.20 clips the assembled USER_REQUEST at 192,000 UTF-8 bytes,
// independently of the model's token window. Leave room for ACP framing.
export const ANTIGRAVITY_MAX_PROMPT_BYTES = 160_000;

export function isAntigravityPromptBudgetError(error: string | undefined): boolean {
	return typeof error === "string" && /^Antigravity context is too large to transfer safely \(\d+ UTF-8 bytes; safe limit 160000\)\. The request was not sent\. Retry after context compaction, reduce the new input, or switch models\.$/.test(error);
}

/** Count the serialized text actually replayed, plus appended instructions.
 * Images are separate ACP blocks, not base64 text inside USER_REQUEST. */
export function antigravityPromptBytes(blocks: readonly AcpPromptBlock[], systemPrompt = ""): number {
	return blocks.reduce((bytes, block) => bytes + (block.type === "text" ? Buffer.byteLength(block.text, "utf8") : 0),
		Buffer.byteLength(systemPrompt, "utf8"));
}

export function assertAntigravityPromptFits(blocks: readonly AcpPromptBlock[], systemPrompt = ""): void {
	const bytes = antigravityPromptBytes(blocks, systemPrompt);
	if (bytes > ANTIGRAVITY_MAX_PROMPT_BYTES) {
		throw new Error(`Antigravity context is too large to transfer safely (${bytes} UTF-8 bytes; safe limit ${ANTIGRAVITY_MAX_PROMPT_BYTES}). The request was not sent. Retry after context compaction, reduce the new input, or switch models.`);
	}
}
