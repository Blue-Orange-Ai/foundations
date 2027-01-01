# `@blue-orange-ai/foundations-llm-local`

Run the **llm-client** chat UI (`<Assistant />` and its building blocks)
against **coding agents on the user's own machine**, such as Claude Code, Codex or
any [ACP](https://agentclientprotocol.com) agent. Use it in an Electron app or
in a browser page backed by a localhost server.

The design follows [T3 Code](https://github.com/pingdotgg/t3code):

```
 renderer / browser                     Node (Electron main, CLI, dev server)
┌──────────────────────────┐          ┌──────────────────────────────────────┐
│ <LlmAgentProvider        │  IPC  or │ LocalAgentHost                       │
│   transport={transport}> │◀────────▶│  ├─ ClaudeCodeAdapter → `claude -p`  │
│   <Assistant />          │ WebSocket│  ├─ CodexAdapter      → `codex exec` │
│ LocalAgentTransport      │          │  └─ AcpAdapter        → any ACP agent│
└──────────────────────────┘          └──────────────────────────────────────┘
```

- **Questions and approvals** show up in the chat. When an agent needs a
  decision (Claude Code's `AskUserQuestion`, a tool call outside the access
  mode, an ACP `session/request_permission`), the host sends a `REQUEST` event.
  The thread renders it with core's `Questionnaire`, and the answer goes back
  through `transport.respond()`.
- **Diffs, modes and slash commands.** Edit tool calls carry the change
  (`action.diffs`), which the thread shows as a unified diff. Agents with
  modes (Claude Code's Default / Plan, an ACP agent's own) get a mode chip in
  the composer. Typing `/` lists the agent's slash commands. See
  [Modes and commands](#modes-and-commands).
- **Host** (Node only) owns the agent processes. Each agent sits behind a
  `ProviderAdapter` that turns its native protocol into llm-client
  `StreamEvent`s: text, thinking, tool actions, usage and errors. The host
  routes each turn by model (`claude-code/sonnet`, `codex/default`, …). It
  keeps each UI conversation bound to the agent's own session, so follow-ups
  resume it. It also answers permission requests.
- **Transport** (browser-safe) implements llm-client's `AgentTransport`, so the
  existing UI works unchanged.
- **Channel**: Electron IPC (via a preload bridge), a token-protected
  localhost WebSocket, or in-process. The messages are the same JSON on all three.

The current llm-agent HTTP usage (`<LlmAgentProvider uri=…>`) is unaffected.

## Entry points

| Import | Runs in | What |
| --- | --- | --- |
| `@blue-orange-ai/foundations-llm-local` | renderer / browser | `LocalAgentTransport`, `createIpcConnection`, `createWebSocketConnection`, `useLocalAgentTransport`, protocol types |
| `…/server` | Node | `LocalAgentHost`, adapters, `serveLocalAgent` (WebSocket), `createInProcessConnection`, thread stores |
| `…/electron/main` | Electron main | `attachLocalAgentToIpc(host, ipcMain)` |
| `…/electron/preload` | Electron preload | `exposeLocalAgentBridge(contextBridge, ipcRenderer)` |

Electron is not a dependency; the glue is typed structurally.

## Electron

```ts
// main.ts
import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import { LocalAgentHost, createFileThreadStore } from '@blue-orange-ai/foundations-llm-local/server';
import { attachLocalAgentToIpc } from '@blue-orange-ai/foundations-llm-local/electron/main';

const host = new LocalAgentHost({
    cwd: projectDir,                       // where the agents work
    access: 'workspace-write',             // 'read-only' | 'workspace-write' | 'full-access'
    // whenOutsideAccess: 'ask',           // default: ask in the chat; 'deny' to refuse silently
    threadStore: createFileThreadStore(path.join(app.getPath('userData'), 'agent-threads.json')),
    // onPermissionRequest: async (req) => /* decide yourself (e.g. a native dialog); skips the chat */,
});
attachLocalAgentToIpc(host, ipcMain);
app.on('before-quit', () => host.dispose());
```

```ts
// preload.ts
import { contextBridge, ipcRenderer } from 'electron';
import { exposeLocalAgentBridge } from '@blue-orange-ai/foundations-llm-local/electron/preload';

exposeLocalAgentBridge(contextBridge, ipcRenderer);
```

```tsx
// renderer
import { LlmAgentProvider, Assistant } from '@blue-orange-ai/foundations-llm-client';
import { useLocalAgentTransport } from '@blue-orange-ai/foundations-llm-local';

export const AgentChat = ({ projectDir }: { projectDir: string }) => {
    const transport = useLocalAgentTransport({ cwd: projectDir }); // uses the preload bridge
    if (!transport) return null;
    return (
        <LlmAgentProvider transport={transport} welcome={{ appName: 'My app' }}>
            <Assistant />
        </LlmAgentProvider>
    );
};
```

The preload entry has no runtime imports, so its built file also works in a
sandboxed preload.

## Browser + localhost server

```ts
// node
import { LocalAgentHost, serveLocalAgent } from '@blue-orange-ai/foundations-llm-local/server';
const { url } = await serveLocalAgent(new LocalAgentHost({ cwd: process.cwd() }), { port: 7421 });
// url = ws://127.0.0.1:7421/?token=… (pass it to the page)
```

```tsx
const transport = useLocalAgentTransport({ url });
```

The server binds to `127.0.0.1` and requires a random token by default.
The agents can run commands, so any web page could otherwise connect to the port.

## Agents

| Adapter | Default id | Process | Session continuity | Access control |
| --- | --- | --- | --- | --- |
| `ClaudeCodeAdapter` | `claude-code` | `claude -p` with stream-json in and out, as an SDK host (`--permission-prompt-tool stdio`), one per turn | `--resume <session_id>` | `--permission-mode` (`manual` / `acceptEdits` / `bypassPermissions`). Its `can_use_tool` requests go to the host. `AskUserQuestion` is asked in the chat. |
| `CodexAdapter` | `codex` | `codex exec --json` per turn | `codex exec … resume <thread_id>` | `--sandbox` (`read-only` / `workspace-write` / `danger-full-access`). `codex exec` never asks. |
| `AcpAdapter` | you choose | one long-lived ACP agent (JSON-RPC over stdio) | one ACP session per conversation (`session/load` when supported) | `session/request_permission` goes to the host. |

### Modes and commands

`transport.getSessionInfo({ model, conversation_id })` returns an
`AgentSessionInfo` (`modes`, `current_mode`, `commands`) before the first turn.
The `Assistant` calls it whenever the session or model changes. During a turn,
adapters send `SESSION` events when either changes. The chosen mode travels on
each turn as `request.mode`.

| Adapter | Modes | Slash commands | Diffs |
| --- | --- | --- | --- |
| Claude Code | `default` (the host's access level) and `plan` (`--permission-mode plan`). Its `ExitPlanMode` call becomes an "Approve and start / Keep planning" card. Approving it moves the session to the access level's mode, and the chip back to Default. | From the CLI's `initialize` response (built-ins, skills, custom commands). No model call; cached per folder for 10 minutes and refreshed on every turn. | From `Edit` / `MultiEdit` / `Write` inputs. A `Write` is compared with the file on disk, and edits are placed at their line in the file. |
| ACP | The agent's `modes` from `session/new` / `session/load`. `session/set_mode` is called before a turn when the user picked another one; an unknown or refused mode keeps the agent's. | `available_commands_update`. `getSessionInfo` opens the ACP session early, and the first turn reuses it. | Tool-call `diff` content. |
| Codex | — | — | — (`codex exec` reports which files changed, not how) |

Slash commands are sent as the message text (`/review 42`), as the agent
expects them.

### How permission requests are decided

1. If you passed `onPermissionRequest`, it decides. Pass `accessPolicy` to never ask.
2. Otherwise, tool calls the access mode covers are allowed:
   - `read-only`: read, search, think and fetch
   - `workspace-write`: those, plus edit and move
   - `full-access`: everything
3. Anything else is put to the user in the chat (`whenOutsideAccess: 'ask'`,
   the default), or refused (`'deny'`).

Stopping the turn cancels any question still waiting.
`host.pendingRequests()` lists the waiting ones, e.g. for a dock badge.

```ts
new LocalAgentHost({
    adapters: [
        new ClaudeCodeAdapter(),
        new CodexAdapter({ models: [{ id: 'gpt-5-codex', displayName: 'GPT-5 Codex', default: true }] }),
        new AcpAdapter({ id: 'gemini', displayName: 'Gemini CLI', command: 'gemini', args: ['--experimental-acp'] }),
    ],
});
```

Agents that are not installed are dropped from the model list.
`transport.getProviders()` reports why. If a conversation has history but no
agent session to resume (a new agent, or a lost binding), the adapter prepends
the earlier messages as a transcript.

Writing an adapter for another agent means implementing `ProviderAdapter`:
`checkAvailability`, `listModels`, and `runTurn(input, ctx)`. In `runTurn`, emit
`StreamEvent`s and call `ctx.setThreadId()`. Implement `describeSession` too
if the agent has modes or slash commands.

## Attachments

A message's `attachments` are ids. `resolveAttachments` turns them into files on
this machine, and each agent gets them the best way it can take them:

```ts
new LocalAgentHost({
    resolveAttachments: (ids, request) => ids.map((id) => findUpload(id, request.conversation_id)),
    // → { path, name, contentType, size }; throw when one is missing
});
```

The ids come from the client, so check that each names a file the user attached.
On the client, llm-client's `attachmentStore` keeps the files and gives them ids.

| Agent | Pictures (PNG, JPEG, GIF, WebP) | Everything else |
| --- | --- | --- |
| Claude Code | in the message | named by path, for its tools to open |
| Codex | `codex exec -i` | named by path |
| ACP agents | in the message, when the agent says it takes images | sound in the message when it takes audio; otherwise a `resource_link` |

Claude Code and Codex cannot watch a video or hear a sound themselves. They get
the path, and can use what is installed on the machine, such as `ffmpeg`.
Keep attachments inside `cwd`: agents may have to ask before reading elsewhere.

## Develop

```bash
npm start        # Vite dev page: the stock <Assistant/> against agents on this machine
                 # LLM_LOCAL_CWD=/some/project npm start   to choose the folder
npm test         # Vitest — adapters run against fake CLIs / a fake ACP agent
npm run build
```

The dev page needs `core` and `llm-client` built first (`npx lerna run build`).

## Not yet covered

- Codex approvals. `codex exec` never asks, so its sandbox is fixed up front.
  Interactive Codex approvals need its `app-server` protocol.
- Codex's `app-server` protocol (streaming deltas, approvals). The adapter uses
  `codex exec --json`, so Codex answers arrive per message rather than token
  by token.
