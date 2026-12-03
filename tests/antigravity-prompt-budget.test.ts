import assert from "node:assert/strict";
import { test } from "node:test";
import { antigravityPromptBytes, assertAntigravityPromptFits, ANTIGRAVITY_MAX_PROMPT_BYTES } from "../src/agent/antigravity/prompt-budget.ts";
import { toAntigravityPromptBlocks } from "../src/agent/antigravity/transcript.ts";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";

test("ACP budget uses aggregate UTF-8 bytes and appended instructions, not characters or image base64", () => {
	const blocks = [{ type: "text" as const, text: "ä😀" }, { type: "image" as const, data: "X".repeat(200_000), mimeType: "image/png" }, { type: "text" as const, text: "ß" }];
	assert.equal(antigravityPromptBytes(blocks, "ö"), 10);
	assert.doesNotThrow(() => assertAntigravityPromptFits(blocks));
	const boundary = [{ type: "text" as const, text: "ä".repeat((ANTIGRAVITY_MAX_PROMPT_BYTES - 2) / 2) }];
	assert.doesNotThrow(() => assertAntigravityPromptFits(boundary, "ß"));
	assert.throws(() => assertAntigravityPromptFits(boundary, "ß!"), /160001 UTF-8 bytes/);
});

test("replay measurement includes explain arguments and latest learner result, preserving images and side text", () => {
	const image = { type: "image" as const, data: "aW1hZ2U=", mimeType: "image/png" };
	const answer = "Der Grund für den Ärger ist die Interpretation. Welche Konsequenz ist gemeint?";
	const question = fauxAssistantMessage([fauxToolCall("explain", { question: "Auslöser und Ursache?" }, { id: "explain-1" })], { stopReason: "toolUse" });
	const blocks = toAntigravityPromptBlocks([
		{ role: "user", content: "Old lesson", timestamp: 1 }, question,
		{ role: "toolResult", toolCallId: "explain-1", toolName: "explain", content: [{ type: "text", text: answer }, image], isError: false, timestamp: 2 },
		{ role: "user", content: "Side conversation: Bitte eine konkrete Erklärung.", timestamp: 3 },
	]);
	const text = blocks.flatMap(b => b.type === "text" ? [b.text] : []).join("");
	assert.match(text, /\[tool call explain\]/);
	assert.ok(text.includes(answer));
	assert.ok(text.includes("Side conversation"));
	assert.deepEqual(blocks.filter(b => b.type === "image"), [image]);
	assert.equal(antigravityPromptBytes(blocks), Buffer.byteLength(text, "utf8"));
});
