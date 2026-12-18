import { createHash } from "node:crypto";
import { join } from "node:path";
import { externalCliEnv } from "../../core/auth-env.ts";

type ClaudeLaunchEnvironment = Readonly<Record<string, string | undefined>>;

const DIRECT = "https://api.anthropic.com";
export const FOLLOW_UP_MINIMUM_CLI = "2.1.351";

export interface ClaudeLessonRoute {
	/** An opaque binding, never included in the shell arguments or transcript. */
	fingerprint: string;
	key: string;
}

export interface ClaudeLessonReceipt {
	fingerprint: string;
	model: string;
}

export function supportedClaudeApiMode(version: string | null): boolean {
	if (!version || !/^\d+\.\d+\.\d+$/.test(version)) return false;
	const [major, minor, patch] = version.split(".").map(Number);
	return major! > 2 || major === 2 && (minor! > 1 || minor === 1 && patch! >= 351);
}

/** A launch owner opts in to a first-party BYOK mode explicitly; a native
 * login, key helper, cloud profile, gateway, or app-injected API key never
 * becomes authority to make an extra call through this adapter. */
export function claudeDirectApiRoute(env: ClaudeLaunchEnvironment = externalCliEnv()): ClaudeLessonRoute | undefined {
	const key = env.ANTHROPIC_API_KEY;
	if (!key || !/^sk-ant-api\d{2}-\S+$/.test(key)) return;
	if (env.ANTHROPIC_BASE_URL && env.ANTHROPIC_BASE_URL.replace(/\/$/, "") !== DIRECT) return;
	if (Object.entries(env).some(([name, value]) => !!value && (
		/^(?:HTTP|HTTPS|ALL)_PROXY$/i.test(name)
		|| /^CLAUDE_CODE_USE_/i.test(name)
		|| /^(?:ANTHROPIC_AUTH_TOKEN|ANTHROPIC_CUSTOM_HEADERS|ANTHROPIC_API_KEY_HELPER|CLAUDE_CODE_OAUTH_TOKEN)$/i.test(name)
	))) return;
	return { fingerprint: createHash("sha256").update(key).digest("hex"), key };
}

/** Direct API selection and separate opt-in to a possible extra charge. */
export function claudeLessonRoute(env: ClaudeLaunchEnvironment = externalCliEnv()): ClaudeLessonRoute | undefined {
	return env.LH_CLAUDE_CODE_FIRST_PARTY_FOLLOW_UP === "1" ? claudeDirectApiRoute(env) : undefined;
}

/** A bare, ephemeral, first-party launch. Copy only OS bootstrap variables.
 * An ordinary native login never reads or passes through this environment. */
export function claudeLessonEnv(route: ClaudeLessonRoute, privateDir: string, optional: boolean, source = process.env): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { NODE_ENV: "production" };
	for (const [k,v] of Object.entries(source)) {
		if (/^(?:PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|LANG|LC_ALL|TZ)$/i.test(k) && v !== undefined) env[k] = v;
	}
	return {
		...env, HOME: privateDir, USERPROFILE: privateDir, APPDATA: privateDir, LOCALAPPDATA: privateDir,
		TMP: privateDir, TEMP: privateDir, TMPDIR: privateDir, XDG_CONFIG_HOME: privateDir, XDG_CACHE_HOME: privateDir,
		XDG_DATA_HOME: privateDir, XDG_STATE_HOME: privateDir, CLAUDE_CONFIG_DIR: join(privateDir, "config"),
		ANTHROPIC_API_KEY: route.key, ANTHROPIC_BASE_URL: DIRECT,
		// Official embedded-host route contract; managed provider/model
		// allowlists and permission restrictions stay in force.
		CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: "1",
		DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
		...(optional ? { CLAUDE_CODE_MAX_RETRIES: "0", ENABLE_TOOL_SEARCH: "false" } : {}),
	};
}

export const ENV_KEY_SOURCE = "ANTHROPIC_API_KEY";
const record = (value: unknown) => value && typeof value === "object" ? value as Record<string, unknown> : undefined;
export function isClaudeApiKeyPreflight(value: unknown): boolean {
	const account = record(record(value)?.account);
	return account?.apiKeySource === ENV_KEY_SOURCE && account.tokenSource === "none";
}

export function readClaudeApiInit(value: unknown, fingerprint: string): ClaudeLessonReceipt | undefined {
	const init = record(value);
	if (init?.type !== "system" || init.subtype !== "init" || init.apiKeySource !== ENV_KEY_SOURCE ||
		typeof init.model !== "string" || !/^claude-[a-z0-9-]+$/.test(init.model) ||
		typeof init.claude_code_version !== "string" || !supportedClaudeApiMode(init.claude_code_version)) return;
	return { fingerprint, model: init.model };
}
