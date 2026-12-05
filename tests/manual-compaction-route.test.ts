import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createFauxCore, createProvider, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-manual-compaction-"));
process.env.LH_DATA_DIR = path.join(root, "data");
process.env.LH_SYNC_DIR = path.join(root, "sync");
process.env.LH_AUTH_FILE = path.join(root, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}");
const fetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Unexpected network in manual compaction tests"); };
after(() => { globalThis.fetch = fetch; fs.rmSync(root, { recursive: true, force: true }); });

const { POST } = await import("../app/api/chats/[id]/compact/route.ts");
const { piModels } = await import("../src/agent/models.ts");
const { activeCompactionOf, newMessageId, newUserMessage, pendingQuestionOf, toLlmMessages } = await import("../src/core/index.ts");
const { subscribe } = await import("../src/core/events.ts");
const { MODELS_NOT_CONFIGURED_CODE } = await import("../src/core/settings.ts");
const { awaitCompaction, compactionInFlight, projectedContextTokens } = await import("../src/server/compaction.ts");
const { deviceSync } = await import("../src/server/device-sync.ts");
const { claimPreparingTurn } = await import("../src/server/turn-preparation.ts");
const { isTurnRunning } = await import("../src/server/turn-liveness.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { writeSettings } = await import("../src/store/settings.ts");
const { cloudFolderStore } = await import("../src/sync/folder-store.ts");
const { PeerSyncFolder } = await import("../src/sync/peer.ts");

const faux = createFauxCore({});
const model = { ...faux.getModel(), provider: "offline-manual-compaction", id: "route" };
piModels().setProvider(createProvider({
	id: model.provider,
	models: [model],
	auth: { apiKey: { name: "offline", resolve: async () => ({ auth: {} }) } },
	api: { stream: faux.streamSimple, streamSimple: faux.streamSimple },
}));
const thresholdTokens = 100_000;
writeSettings({ compaction: { thresholdTokens } });

function send(id: string) {
	return POST(new Request(`http://localhost/api/chats/${id}/compact`, { method: "POST" }), { params: Promise.resolve({ id }) });
}

function savedChat(...messages: Parameters<typeof chatStore.saveMessages>[1]) {
	const chat = chatStore.createChat("Offline manual compaction");
	chatStore.saveMessages(chat.id, messages);
	chatStore.saveSettings(chat.id, { model: { provider: model.provider, id: model.id } });
	return chat.id;
}

function history() {
	return [newUserMessage(`EARLIER LESSON ${"a".repeat(32_000)}`), newUserMessage(`RECENT LESSON ${"b".repeat(90_000)}`), newUserMessage("My latest explanation")];
}

test("the route compacts below the automatic trigger using the saved session's model, holds the turn gate and preserves the pending question", { timeout: 10_000 }, async () => {
	const question = { ...fauxAssistantMessage(fauxToolCall("quiz", {
		question: "Which answer?", options: [{ label: "A" }, { label: "B" }], correctAnswer: "A", explanation: "A is right.",
	})), id: newMessageId() };
	const messages = [...history(), question];
	const id = savedChat(...messages);
	assert.ok(projectedContextTokens(messages, 1000) < thresholdTokens);
	assert.ok(pendingQuestionOf(messages));
	const liveStates: Array<{ running: boolean; locked: boolean; turn: boolean }> = [];
	const recordChanges: boolean[] = [];
	const off = subscribe((event) => {
		if (event.type === "compaction-changed" && event.chatId === id) liveStates.push({ running: event.running, locked: compactionInFlight(id), turn: isTurnRunning(id) });
		if (event.type === "record-changed" && event.chatId === id) {
			const record = chatStore.getChat(id)!;
			const marker = activeCompactionOf(record.messages);
			recordChanges.push(!!marker && !!record.turns?.some((turn) => turn.messageId === marker.id));
		}
	});
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	let summaryInput = "";
	faux.setResponses([async (context) => {
		summaryInput = JSON.stringify(context.messages);
		entered.resolve();
		await release.promise;
		return fauxAssistantMessage("Summary of the earlier lesson.");
	}]);
	const first = send(id);
	try {
		await Promise.race([entered.promise, first.then(async (response) => assert.fail(await response.clone().text()))]);
		assert.equal((await send(id)).status, 409);
		assert.equal(compactionInFlight(id), true);
		let turnGatePassed = false;
		const nextTurn = awaitCompaction(id).then(() => { turnGatePassed = true; return claimPreparingTurn(id); });
		await Promise.resolve();
		assert.equal(turnGatePassed, false);
		release.resolve();
		const response = await first;
		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { ok: true, status: "compacted" });
		const nextOwner = await nextTurn;
		assert.ok(nextOwner);
		nextOwner.finish();
		const saved = chatStore.getChat(id)!;
		assert.deepEqual(saved.messages.slice(0, -1), messages);
		assert.deepEqual(pendingQuestionOf(saved.messages), pendingQuestionOf(messages));
		assert.equal(activeCompactionOf(saved.messages)?.details.model, `${model.provider}:${model.id}`);
		const projected = JSON.stringify(toLlmMessages(saved.messages));
		assert.match(projected, /My latest explanation/);
		assert.match(projected, /Which answer/);
		assert.match(summaryInput, /EARLIER LESSON/);
		assert.doesNotMatch(summaryInput, /RECENT LESSON|Which answer/);
		assert.deepEqual(recordChanges, [true]);
		assert.deepEqual(liveStates, [{ running: true, locked: true, turn: false }, { running: false, locked: false, turn: false }]);
		assert.deepEqual(await (await send(id)).json(), { ok: true, status: "insufficient-history" });
	} finally {
		off();
		release.resolve();
		await first;
	}
});

test("a short transcript returns an explicit no-op, without dispatch or a write", async () => {
	const id = savedChat(newUserMessage("Short chat"), newUserMessage("My latest message"));
	const original = chatStore.getChat(id);
	let dispatched = false;
	faux.setResponses([() => { dispatched = true; return fauxAssistantMessage("Should not summarize."); }]);
	const response = await send(id);
	assert.equal(response.status, 200);
	assert.deepEqual(await response.json(), { ok: true, status: "insufficient-history" });
	assert.equal(dispatched, false);
	assert.deepEqual(chatStore.getChat(id), original);
});

test("an empty summary leaves the record intact and releases the gate for retry", async () => {
	const id = savedChat(...history());
	const original = chatStore.getChat(id);
	faux.setResponses([fauxAssistantMessage("")]);
	assert.equal((await send(id)).status, 502);
	assert.equal(compactionInFlight(id), false);
	assert.deepEqual(chatStore.getChat(id), original);
	faux.setResponses([fauxAssistantMessage("Summary on retry.")]);
	assert.deepEqual(await (await send(id)).json(), { ok: true, status: "compacted" });
});

test("unknown, locally owned and remotely locked sessions are refused before model selection", async () => {
	assert.equal((await send("unknown-chat")).status, 404);
	const id = chatStore.createChat("No model configured").id;
	const owner = claimPreparingTurn(id)!;
	try { assert.equal((await send(id)).status, 409); }
	finally { owner.finish(); }
	const previous = Reflect.get(globalThis, "__lhDeviceSync");
	Reflect.set(globalThis, "__lhDeviceSync", { remoteLockFor: () => ({ deviceName: "Other device" }) });
	try {
		const response = await send(id);
		assert.equal(response.status, 409);
		assert.match(await response.text(), /Other device/);
	} finally { Reflect.set(globalThis, "__lhDeviceSync", previous); }
	const noModel = await send(id);
	assert.equal(noModel.status, 503);
	assert.equal((await noModel.json()).code, MODELS_NOT_CONFIGURED_CODE);
});

test("the route holds the session while an earlier sync cycle finishes, then summarizes the refreshed record", { timeout: 10_000 }, async () => {
	const id = savedChat(...history());
	const waiting = Promise.withResolvers<void>();
	const synced = Promise.withResolvers<void>();
	const previous = Reflect.get(globalThis, "__lhDeviceSync");
	Reflect.set(globalThis, "__lhDeviceSync", {
		remoteLockFor: () => null,
		waitForCurrentCycle: () => { waiting.resolve(); return synced.promise; },
	});
	let summaryInput: string | undefined;
	faux.setResponses([(context) => {
		summaryInput = JSON.stringify(context.messages);
		return fauxAssistantMessage("Summary of the synchronized lesson.");
	}]);
	const request = send(id);
	try {
		await Promise.race([waiting.promise, request.then(async (response) => assert.fail(await response.clone().text()))]);
		assert.equal(compactionInFlight(id), true);
		assert.equal(summaryInput, undefined);
		assert.equal((await send(id)).status, 409);
		const replacement = [newUserMessage("SYNCHRONIZED EARLIER LESSON"), ...history().slice(1)];
		chatStore.saveMessages(id, replacement);
		synced.resolve();
		assert.deepEqual(await (await request).json(), { ok: true, status: "compacted" });
		assert.match(summaryInput ?? "", /SYNCHRONIZED EARLIER LESSON/);
		assert.deepEqual(chatStore.getChat(id)?.messages.slice(0, -1), replacement);
	} finally {
		synced.resolve();
		await request;
		Reflect.set(globalThis, "__lhDeviceSync", previous);
	}
});

test("Device Sync advertises and releases the compaction lock in a local test folder", { timeout: 10_000 }, async () => {
	const id = savedChat(...history());
	const target = path.join(root, "peer");
	fs.mkdirSync(target);
	const sync = deviceSync();
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	faux.setResponses([async () => {
		entered.resolve();
		await release.promise;
		return fauxAssistantMessage("Summary from a synced device.");
	}]);
	let request: Promise<Response> | undefined;
	try {
		await sync.connect({ endpoint: { kind: "folder", path: target }, target: { kind: "create", name: "Offline compaction" } });
		const status = sync.status();
		assert.ok(status.sync);
		const folder = new PeerSyncFolder(cloudFolderStore(target), status.sync.id, null);
		const lockIsPresent = async () => (await folder.listLocks()).some((lock) => lock.chatId === id && lock.deviceId === status.deviceId);
		const expectLock = async (present: boolean) => {
			const end = Date.now() + 2000;
			while (Date.now() < end && await lockIsPresent() !== present) await delay(20);
			assert.equal(await lockIsPresent(), present);
		};
		request = send(id);
		await Promise.race([entered.promise, request.then(async (response) => assert.fail(await response.clone().text()))]);
		await expectLock(true);
		release.resolve();
		assert.deepEqual(await (await request).json(), { ok: true, status: "compacted" });
		await expectLock(false);
	} finally {
		release.resolve();
		await request;
		sync.disconnect();
	}
});
