// Public (browser-safe) API of @blue-orange-ai/foundations-llm-local.
//
// Use in the UI process: build a LocalAgentTransport over an IPC or WebSocket
// connection and hand it to llm-client's <LlmAgentProvider transport={...}>.
// The host lives in `@blue-orange-ai/foundations-llm-local/server`; Electron
// glue in `/electron/main` and `/electron/preload`.

export * from './protocol';
export * from './client/LocalAgentTransport';
export * from './client/connections';
export * from './client/useLocalAgentTransport';
