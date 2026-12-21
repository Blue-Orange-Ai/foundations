// ---------------------------------------------------------------------------
// Child-process helpers shared by the adapters.
// ---------------------------------------------------------------------------

import { ChildProcess, spawn, SpawnOptions } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface CommandSpec {
    /** Executable to run (default: the agent's CLI name, resolved on PATH). */
    command: string;
    /** Arguments placed before the adapter's own (e.g. a script path for `node`). */
    prefixArgs?: string[];
    /** Extra environment variables for the agent process. */
    env?: Record<string, string | undefined>;
}

export const spawnAgent = (spec: CommandSpec, args: string[], options: SpawnOptions = {}): ChildProcess =>
    spawn(spec.command, [...(spec.prefixArgs || []), ...args], {
        ...options,
        env: { ...process.env, ...spec.env, ...(options.env || {}) },
        stdio: ['pipe', 'pipe', 'pipe'],
        // On Windows the CLIs are usually .cmd shims, which need a shell.
        shell: process.platform === 'win32',
        windowsHide: true,
    });

/** Invoke `onLine` for every newline-delimited line the stream emits. */
export const readLines = (stream: NodeJS.ReadableStream, onLine: (line: string) => void) => {
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    rl.on('line', (line) => {
        const trimmed = line.trim();
        if (trimmed) onLine(trimmed);
    });
    return rl;
};

/** Parse a JSON line, or undefined when it is not JSON (agents log to stdout too). */
export const parseJsonLine = (line: string): any => {
    if (!line.startsWith('{')) return undefined;
    try {
        return JSON.parse(line);
    } catch {
        return undefined;
    }
};

/** Collect the tail of stderr so a failed turn can say why. */
export const collectTail = (stream: NodeJS.ReadableStream | null, max = 4000) => {
    let tail = '';
    stream?.on('data', (chunk) => {
        tail = (tail + chunk.toString()).slice(-max);
    });
    return () => tail.trim();
};

/** Resolve when the process exits; never rejects (spawn errors resolve with `error`). */
export const waitForExit = (child: ChildProcess) =>
    new Promise<{ code: number | null; signal: NodeJS.Signals | null; error?: Error }>((resolve) => {
        let settled = false;
        child.once('error', (error) => {
            if (settled) return;
            settled = true;
            resolve({ code: null, signal: null, error });
        });
        child.once('close', (code, signal) => {
            if (settled) return;
            settled = true;
            resolve({ code, signal });
        });
    });

/** Terminate politely, then forcefully if it does not go. */
export const terminate = (child: ChildProcess, graceMs = 3000) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGINT');
    const timer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }, graceMs);
    child.once('close', () => clearTimeout(timer));
};

/** Check a CLI is runnable by asking for its version. */
export const probeCommand = async (spec: CommandSpec, args: string[] = ['--version'], timeoutMs = 10_000) => {
    const child = spawnAgent(spec, args);
    child.stdin?.end();
    let out = '';
    child.stdout?.on('data', (c) => (out += c.toString()));
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    const result = await waitForExit(child);
    clearTimeout(timer);
    if (result.error) {
        return { available: false, reason: `${spec.command} not found (${result.error.message})` };
    }
    if (result.code !== 0) {
        return { available: false, reason: `${spec.command} exited with code ${result.code}` };
    }
    return { available: true, version: out.trim() };
};
