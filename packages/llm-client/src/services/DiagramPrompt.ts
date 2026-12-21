// ---------------------------------------------------------------------------
// Tells the model it can answer with diagrams.
//
// The client draws any ```mermaid fence in a reply, but a model only writes
// one if it knows it may. This text says so; `LlmAgentProvider`'s
// `diagramPrompt` option appends it to the system prompt of every turn, or a
// consumer can place it in their own prompt.
// ---------------------------------------------------------------------------

export const MERMAID_SYSTEM_PROMPT = [
    'This chat renders Mermaid diagrams. When a diagram would explain something better than prose',
    '(a flow, a sequence of calls, a state machine, an architecture, a timeline, a data model),',
    'write it in a fenced code block whose language is `mermaid`, for example:',
    '',
    '```mermaid',
    'flowchart LR',
    '    A[Request] --> B{Cached?}',
    '    B -- yes --> C[Return cached]',
    '    B -- no --> D[Fetch] --> C',
    '```',
    '',
    'Use valid Mermaid syntax (flowchart, sequenceDiagram, classDiagram, stateDiagram-v2,',
    'erDiagram, gantt, pie, mindmap, timeline, …). Quote labels that contain punctuation,',
    'keep one diagram per block, and do not add styling, links, click handlers or images.',
].join('\n');

/**
 * Append the diagram guidance to a system prompt. With no prompt the guidance
 * becomes the whole system prompt, which replaces the agent's default one —
 * pass the agent's prompt when it should be kept.
 */
export const withDiagramPrompt = (systemPrompt?: string): string =>
    systemPrompt && systemPrompt.trim() ? `${systemPrompt.trim()}\n\n${MERMAID_SYSTEM_PROMPT}` : MERMAID_SYSTEM_PROMPT;
