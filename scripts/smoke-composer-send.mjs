/** Production UI regression: delayed acknowledgments must not leave the sent
 * draft in the composer or keep the learner above their new message.
 * Uses temporary data and intercepted model requests; never calls a provider.
 * LH_TEST_CHROME=/path/to/chrome node scripts/smoke-composer-send.mjs
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { probeEnv } from "./smoke-demo-runtime.mjs";

assert.ok(process.env.LH_TEST_CHROME, "Set LH_TEST_CHROME to a Chrome executable");
const root = path.resolve(import.meta.dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "lh-composer-send-"));
const records = new Map();
for (const id of ["plain", "sheet", "refused", "newer", "newer-refused"]) {
	const record = { version: 2, id, title: `Composer test ${id}`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
		messages: Array.from({ length: 35 }, (_, i) => ({ id: `${id}-${i}`, role: "user", timestamp: i + 1, content: `History ${i}: ${"Earlier learning notes. ".repeat(12)}` })) };
	if (id === "sheet") record.messages.push({ id: "teacher", role: "assistant", api: "openai-completions", provider: "fixture", model: "synthetic", stopReason: "stop", timestamp: 100,
		content: [{ type: "text", text: "Appendable teacher explanation." }], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } });
	records.set(id, record);
	fs.mkdirSync(path.join(home, "data/chats"), { recursive: true });
	fs.mkdirSync(path.join(home, "data/cheatsheets"), { recursive: true });
	fs.writeFileSync(path.join(home, `data/chats/${id}.json`), JSON.stringify(record));
	fs.writeFileSync(path.join(home, `data/cheatsheets/${id}.md`), "## Reference\n\n" + "Useful reference content.\n\n".repeat(80));
}
fs.writeFileSync(path.join(home, "auth.json"), "{}");
const listener = net.createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const env = { ...probeEnv(process.env, home), LH_DEVICE_DIR: path.join(home, "device"), LH_SYNC_DIR: path.join(home, "sync"), CODEX_HOME: path.join(home, "codex"), CLAUDE_CONFIG_DIR: path.join(home, "claude") };
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], { cwd: root, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
let logs = "", browser;
server.stdout.on("data", chunk => { logs += chunk; });
server.stderr.on("data", chunk => { logs += chunk; });
const held = [];
try {
	await new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`Startup timeout: ${logs}`)), 30000);
		server.stdout.on("data", () => { if (logs.includes("Ready in")) { clearTimeout(timer); resolve(); } });
		server.once("error", reject);
	});
	browser = await puppeteer.launch({ executablePath: process.env.LH_TEST_CHROME, headless: true, userDataDir: path.join(home, "browser") });
	const page = await browser.newPage();
	await page.setViewport({ width: 3000, height: 1000 });
	page.setDefaultTimeout(15000);
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	const model = { id: "synthetic", name: "Synthetic", provider: "fixture", input: ["text"], reasoning: false, supportedLevels: ["off"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 8192, maxTokens: 1024 };
	const slot = { model: { provider: "fixture", id: "synthetic" }, thinkingLevel: "off" };
	const catalog = { models: [model], providers: [{ id: "fixture", label: "Fixture", keyPresent: true }], defaults: null, slots: { strong: slot, cheap: slot, vision: slot }, rolePins: {} };
	await page.setRequestInterception(true);
	page.on("request", async request => {
		const url = new URL(request.url());
		if (url.origin !== origin) return request.abort();
		const respond = body => request.respond({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
		if (url.pathname === "/api/models") return respond(catalog);
		if (url.pathname === "/api/events" || url.pathname.endsWith("/stream")) return request.respond({ status: 204 });
		if (url.pathname === "/api/chat") { held.push(request); return; }
		const id = url.pathname.match(/^\/api\/chats\/([^/]+)$/)?.[1];
		if (id && request.method() === "GET" && records.has(id)) return respond({ ...records.get(id), turns: [], turnInFlight: false });
		return request.continue();
	});
	const selector = '[data-testid="composer"] [data-file-path-input]';
	const draft = () => page.$eval(selector, el => el.textContent);
	const fill = text => page.$eval(selector, (el, value) => { el.focus(); el.textContent = value; el.dispatchEvent(new Event("input", { bubbles: true })); }, text);
	for (const id of records.keys()) {
		await page.goto(`${origin}/chat/${id}${id === "sheet" ? "?view=cheatsheet" : ""}`, { waitUntil: "domcontentloaded" });
		await page.waitForSelector(selector);
		await page.waitForFunction(() => !document.querySelector('[data-testid="setup-cta"], [data-testid="setup-cta-keys"]'));
		if (id === "sheet") {
			await page.waitForSelector('[data-testid="cheat-sheet-view"]');
			await page.click('[data-testid="add-to-cheatsheet"]');
			await page.waitForFunction(() => document.querySelector('[data-testid="cheat-sheet-view"]')?.textContent.includes("Appendable teacher explanation."));
			await page.waitForFunction(() => document.querySelector('[data-testid="cheat-sheet-save"]')?.textContent === "Saved");
			const saved = await (await fetch(`${origin}/api/chats/sheet/cheatsheet`)).json();
			assert.ok(saved.markdown.includes("Appendable teacher explanation."));
			console.log("PASS plus: open sheet updates and persists the teacher answer");
		}
		await page.waitForFunction(() => {
			const row = document.querySelector('[data-testid="user-message"]');
			let el = row?.parentElement;
			while (el && !(el.scrollHeight > el.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
			return !!el && el.scrollTop > 100;
		});
		await page.$eval('[data-testid="user-message"]', row => {
			let el = row.parentElement;
			while (el && !(el.scrollHeight > el.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
			el.scrollTop = 0;
		});
		const text = `Sent message for ${id}`;
		await fill(text);
		await page.keyboard.press("Enter");
		await page.waitForFunction(value => [...document.querySelectorAll('[data-testid="user-message"]')].some(el => el.textContent.includes(value)), {}, text);
		assert.equal(await draft(), "", `${id}: clear before HTTP acknowledgment`);
		await page.waitForFunction(value => {
			const row = [...document.querySelectorAll('[data-testid="user-message"]')].find(el => el.textContent.includes(value));
			const rect = row?.getBoundingClientRect();
			return rect && rect.top >= 0 && rect.bottom <= document.querySelector('[data-testid="composer"]').getBoundingClientRect().top + 1;
		}, { timeout: 2000 }, text);
		const geometry = await page.evaluate(value => {
			const row = [...document.querySelectorAll('[data-testid="user-message"]')].find(el => el.textContent.includes(value));
			const rect = row.getBoundingClientRect();
			return { top: rect.top, bottom: rect.bottom, dockTop: document.querySelector('[data-testid="composer"]').getBoundingClientRect().top };
		}, text);
		assert.ok(geometry.top >= 0 && geometry.bottom <= geometry.dockTop + 1, `${id}: new message visible above composer: ${JSON.stringify(geometry)}`);
		if (id === "sheet") assert.ok(await page.$('[data-testid="cheat-sheet-view"]'), "sheet remains open");
		// Hold the request after the optimistic append, reproducing server latency.
		await new Promise(resolve => setTimeout(resolve, 750));
		assert.equal(await draft(), "");
		if (id.startsWith("newer")) await fill("New draft written while sending");
		const request = held.shift();
		assert.ok(request, "send reached the held transport");
		assert.equal(JSON.parse(request.postData()).input.text, text);
		if (id.endsWith("refused")) {
			await request.respond({ status: 500, body: "Synthetic send refusal" });
			await page.waitForFunction(() => document.body.textContent.includes("Synthetic send refusal"));
			assert.equal(await draft(), id === "refused" ? text : "New draft written while sending");
		} else {
			records.get(id).messages.push({ id: `saved-${id}`, role: "user", timestamp: Date.now(), content: text });
			const adopted = page.waitForResponse(response => response.url() === `${origin}/api/chats/${id}`);
			await request.respond({ status: 200, contentType: "application/json", body: '{"ok":true}' });
			await adopted;
			await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
			await page.waitForFunction(() => !document.querySelector('[data-testid="composer"] button[aria-label="Stop"]'));
			assert.equal(await draft(), id === "newer" ? "New draft written while sending" : "");
		}
		console.log(`PASS ${id}: immediate clear, message visible, ${id.endsWith("refused") ? "safe refusal recovery" : "safe delayed acknowledgment"}`);
	}
	assert.deepEqual(errors, []);
} finally {
	await Promise.all(held.map(request => request.abort().catch(() => {})));
	await browser?.close();
	server.kill();
}
