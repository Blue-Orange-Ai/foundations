import { builtinModules } from "module";
import { resolve } from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import pkg from "./package.json" with { type: "json" };

// Runtime deps, peers and Node builtins all stay external: the browser entry
// must not drag in Node code, and the server entries run in Node/Electron.
const external = [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}),
    ...builtinModules,
    ...builtinModules.map((m) => `node:${m}`),
];

const entries = {
    index: "src/index.ts",
    server: "src/server/index.ts",
    "electron-main": "src/electron/main.ts",
    "electron-preload": "src/electron/preload.ts",
};

/**
 * Dev only: start a LocalAgentHost inside the Vite server (`npm start`) and
 * tell the dev page where it is, so the real <Assistant /> can be exercised
 * against Claude Code / Codex on this machine. Set LLM_LOCAL_CWD to choose the
 * folder the agents work in (default: this package).
 */
const localAgentDevHost = () => {
    let info;
    return {
        name: "llm-local-dev-host",
        // `serve` also covers Vitest; the tests start their own hosts.
        apply: (_config, env) => env.command === "serve" && !process.env.VITEST,
        async configureServer(server) {
            const mod = await server.ssrLoadModule("/src/server/index.ts");
            const host = new mod.LocalAgentHost({ cwd: process.env.LLM_LOCAL_CWD || process.cwd() });
            const served = await mod.serveLocalAgent(host, { port: Number(process.env.LLM_LOCAL_PORT || 0) });
            info = { url: served.url, cwd: process.env.LLM_LOCAL_CWD || process.cwd() };
            server.config.logger.info(`  ➜  local agent host: ${served.url.replace(/token=.*/, "token=…")}`);
            server.httpServer?.once("close", () => {
                served.close();
                host.dispose();
            });
            server.middlewares.use("/__llm-local", (_req, res) => {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify(info));
            });
        },
    };
};

export default defineConfig({
    server: { port: 3001, open: false },
    // The dev host is loaded through Vite's SSR runner; let Node load ws itself.
    ssr: { external: ["ws"] },
    // Dev page only: llm-client pulls in foundations-clients (sockjs-client),
    // which references Node's `global`. Same setup as llm-client's own config.
    optimizeDeps: {
        include: ["@blue-orange-ai/foundations-clients"],
        rolldownOptions: {
            transform: { define: { global: "globalThis" } },
        },
    },
    test: {
        environment: "node",
        include: ["test/**/*.test.ts"],
        testTimeout: 20000,
    },
    build: {
        target: "es2022",
        sourcemap: true,
        lib: {
            entry: Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, resolve(import.meta.dirname, v)])),
            formats: ["es", "cjs"],
            fileName: (format, entryName) => `${entryName}.${format === "es" ? "mjs" : "cjs"}`,
        },
        rolldownOptions: {
            external: (id) => external.some((dep) => id === dep || id.startsWith(`${dep}/`)),
        },
    },
    plugins: [react(), localAgentDevHost()],
});
