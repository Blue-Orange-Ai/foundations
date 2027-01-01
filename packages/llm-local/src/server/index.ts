// Node-only API of @blue-orange-ai/foundations-llm-local: the host that runs
// local coding agents, its adapters, and the WebSocket / in-process glue.

export * from '../protocol';
export * from './ProviderAdapter';
export * from './LocalAgentHost';
export * from './attachments';
export * from './websocket';
export * from './inProcess';
export * from './adapters/ClaudeCodeAdapter';
export * from './adapters/CodexAdapter';
export * from './adapters/AcpAdapter';
export { JsonRpcPeer, JsonRpcError } from './jsonrpc';
