import { MERMAID_SYSTEM_PROMPT, withDiagramPrompt } from './DiagramPrompt';

describe('withDiagramPrompt', () => {
    it('appends the guidance to an existing system prompt', () => {
        expect(withDiagramPrompt('You are helpful.')).toBe(`You are helpful.\n\n${MERMAID_SYSTEM_PROMPT}`);
    });

    it('is the whole prompt when there is none', () => {
        expect(withDiagramPrompt(undefined)).toBe(MERMAID_SYSTEM_PROMPT);
        expect(withDiagramPrompt('  ')).toBe(MERMAID_SYSTEM_PROMPT);
    });
});
