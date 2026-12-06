"use strict";

const { execFile, fork, spawn } = require("node:child_process");
const { statSync } = require("node:fs");
const { get } = require("node:http");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { promisify } = require("node:util");

const shutdownMessage = "learnharness-desktop:shutdown";

if (require.main === module) {
    supervise().catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
} else if (process.send) {
    installBackendShutdown();
}

function installBackendShutdown() {
    const supervisorPid = process.ppid;
    let stopping = false;

    function stop() {
        if (stopping) return;
        stopping = true;
        const deadline = Date.now() + 10_000;

        function notifyNext() {
            // Next installs this handler after bind. Windows ChildProcess.kill() would terminate immediately.
            if (process.listenerCount("SIGTERM")) {
                process.emit("SIGTERM", "SIGTERM");
            } else if (Date.now() < deadline) {
                setTimeout(notifyNext, 50);
            } else {
                process.exit(0);
            }
        }

        notifyNext();
    }

    process.on("message", (message) => {
        if (message === shutdownMessage) stop();
    });
    process.once("disconnect", stop);
    // Also detect parent loss if another process temporarily keeps the IPC handle open.
    setInterval(() => {
        try {
            process.kill(supervisorPid, 0);
        } catch (error) {
            if (error.code === "ESRCH") stop();
        }
    }, 1000).unref();
}

function absoluteEnv(name, requiredType) {
    const value = process.env[name];
    if (!value || !path.isAbsolute(value)) {
        throw new Error(`${name} muss ein absoluter Pfad sein.`);
    }
    const entry = requiredType && statSync(value, { throwIfNoEntry: false });
    if (requiredType && !(requiredType === "file" ? entry?.isFile() : entry?.isDirectory())) {
        throw new Error(`${name} wurde nicht gefunden: ${value}`);
    }
    return path.normalize(value);
}

function desktopConfig() {
    const electron = absoluteEnv("LH_DESKTOP_ELECTRON", "file");
    const app = absoluteEnv("LH_DESKTOP_APP", "directory");
    const profile = absoluteEnv("LH_DESKTOP_PROFILE");
    const url = new URL(process.env.LH_DEV_URL);
    const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];
    if (url.protocol !== "http:" || !loopbackHosts.includes(url.hostname) || !url.port ||
        url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
        throw new Error("LH_DEV_URL muss eine lokale HTTP-Adresse mit explizitem Port sein.");
    }
    const hostname = url.hostname === "[::1]" ? "::1" : url.hostname;
    const cli = path.join(app, "node_modules", "next", "dist", "bin", "next");
    const build = path.join(app, ".next", "BUILD_ID");
    if (!statSync(cli, { throwIfNoEntry: false })?.isFile() || !statSync(build, { throwIfNoEntry: false })?.isFile()) {
        throw new Error(`Die Next-Produktionsinstallation ist unvollständig: ${app}`);
    }
    return { electron, app, profile, url, hostname, cli };
}

function processClosed(child, name) {
    child.on("error", (error) => console.error(`${name}: ${error.message}`));
    return new Promise((resolve) => {
        child.once("close", (code, signal) => resolve({ code, signal }));
    });
}

function isRunning(child) {
    return Boolean(child.pid) && child.exitCode === null && child.signalCode === null;
}

async function ownsListener(backend, url) {
    const netstat = path.join(process.env.SystemRoot, "System32", "netstat.exe");
    const { stdout } = await promisify(execFile)(netstat, ["-ano"], {
        windowsHide: true,
        timeout: 3000,
    });
    // The TCP listener has an unspecified remote address on port zero. Status text is localized.
    const listener = new RegExp(`^\\s*TCP\\s+(\\S+:${url.port})\\s+(?:0\\.0\\.0\\.0|\\[::\\]):0\\s+\\S+\\s+(\\d+)\\s*$`, "gm");
    const localAddresses = new Set([`127.0.0.1:${url.port}`, `[::1]:${url.port}`]);
    const matches = Array.from(stdout.matchAll(listener));
    if (matches.some(([, address, pid]) => !localAddresses.has(address) || Number(pid) !== backend.pid)) {
        throw new Error(`TCP-Port ${url.port} wird von einem anderen oder nicht ausschließlich lokal gebundenen Prozess verwendet.`);
    }
    return matches.length > 0;
}

function httpReady(url) {
    return new Promise((resolve) => {
        const request = get(new URL("/plugin-loader.js", url), { timeout: 5000, agent: false }, (response) => {
            response.resume();
            resolve(response.statusCode >= 200 && response.statusCode < 400);
        });
        request.on("error", () => resolve(false));
        request.on("timeout", () => request.destroy());
    });
}

async function waitForBackend(backend, url, signal) {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline && isRunning(backend) && !signal.aborted) {
        if (await ownsListener(backend, url) && await httpReady(url) &&
            isRunning(backend) && await ownsListener(backend, url)) {
            return;
        }
        await delay(250);
    }
    if (signal.aborted) return;
    throw new Error(isRunning(backend)
        ? `Der Fork antwortet nicht rechtzeitig unter ${url.origin}.`
        : "Der Fork-Server wurde vor der HTTP-Bereitschaft beendet.");
}

async function stopBackend(backend, closed) {
    if (!isRunning(backend)) {
        await closed;
        return;
    }
    if (backend.connected) {
        backend.send(shutdownMessage, (error) => {
            if (error && backend.connected) {
                console.error(`Der Stopphinweis konnte nicht gesendet werden: ${error.message}`);
                backend.disconnect();
            }
        });
    }
    const warning = setTimeout(() => {
        console.warn("Der Fork beendet noch laufende Anfragen. Der Lernstand bleibt bis zum Serverende gesperrt.");
    }, 30_000);
    try {
        await closed;
    } finally {
        clearTimeout(warning);
    }
}

async function supervise() {
    const config = desktopConfig();
    const interrupt = new AbortController();
    const onInterrupt = () => interrupt.abort();
    process.on("SIGINT", onInterrupt);
    process.on("SIGTERM", onInterrupt);
    const interrupted = new Promise((resolve) => {
        interrupt.signal.addEventListener("abort", () => resolve({ name: "interrupt" }), { once: true });
    });

    const backendEnv = { ...process.env, NODE_ENV: "production" };
    delete backendEnv.NEXT_MANUAL_SIG_HANDLE;
    const backend = fork(config.cli, ["start", "-H", config.hostname, "--port", config.url.port], {
        cwd: config.app,
        env: backendEnv,
        execArgv: ["--require", __filename],
        stdio: ["ignore", "inherit", "inherit", "ipc"],
        // Keep Next out of libuv's kill-on-parent-exit job so IPC can drain it after a supervisor crash.
        detached: true,
        windowsHide: true,
    });
    const backendClosed = processClosed(backend, "Fork-Server");
    let electron;
    let electronClosed;

    try {
        await waitForBackend(backend, config.url, interrupt.signal);
        if (interrupt.signal.aborted) return;

        console.log(`LearnHarness-Fork bereit unter ${config.url.origin} (Server-PID ${backend.pid}).`);
        electron = spawn(config.electron, [config.app, `--user-data-dir=${config.profile}`], {
            cwd: config.app,
            stdio: ["ignore", "inherit", "inherit"],
        });
        electronClosed = processClosed(electron, "LearnHarness-Fenster");
        const result = await Promise.race([
            backendClosed.then((status) => ({ name: "Fork-Server", ...status })),
            electronClosed.then((status) => ({ name: "LearnHarness-Fenster", ...status })),
            interrupted,
        ]);
        if (result.name === "Fork-Server" || (result.name === "LearnHarness-Fenster" && result.code !== 0)) {
            throw new Error(`${result.name} wurde unerwartet beendet (${result.signal ?? result.code ?? "Startfehler"}).`);
        }
    } finally {
        if (electron && isRunning(electron)) electron.kill();
        await stopBackend(backend, backendClosed);
        if (electronClosed) await electronClosed;
        process.off("SIGINT", onInterrupt);
        process.off("SIGTERM", onInterrupt);
    }
}
