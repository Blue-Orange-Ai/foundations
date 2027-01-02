import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import mermaid from 'mermaid';

import { MarkdownMessage } from './MarkdownMessage';
import { MermaidDiagram } from './MermaidDiagram';

vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), render: vi.fn() } }));

const drawn = '<svg data-testid="drawn"><g><text>A to B</text></g></svg>';

describe('MermaidDiagram', () => {
    beforeEach(() => {
        vi.mocked(mermaid.render).mockResolvedValue({ svg: drawn } as any);
    });

    it('draws the diagram and can show its source', async () => {
        const { container } = render(<MermaidDiagram code={'graph TD\n  A --> B1'} />);
        await waitFor(() => expect(container.querySelector('[data-testid="drawn"]')).not.toBeNull());
        expect(container.textContent).toContain('A to B');

        await userEvent.click(screen.getByLabelText('Show source'));
        expect(container.querySelector('[data-testid="drawn"]')).toBeNull();
        expect(container.querySelector('pre')?.textContent).toBe('graph TD\n  A --> B1');
    });

    it('waits for the closing fence before drawing', () => {
        const { container } = render(<MermaidDiagram code={'graph TD\n  A --'} complete={false} />);
        expect(container.textContent).toContain('Drawing diagram');
        expect(container.querySelector('pre')?.textContent).toBe('graph TD\n  A --');
        expect(mermaid.render).not.toHaveBeenCalled();
    });

    it('falls back to the source with the error when the diagram is invalid', async () => {
        vi.mocked(mermaid.render).mockRejectedValue(new Error('Parse error on line 2:\n...^'));
        const { container } = render(<MermaidDiagram code={'graph TD\n  A -->>'} />);
        await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Parse error on line 2:'));
        expect(container.querySelector('pre')?.textContent).toBe('graph TD\n  A -->>');
    });
});

describe('MarkdownMessage diagrams', () => {
    beforeEach(() => {
        vi.mocked(mermaid.render).mockResolvedValue({ svg: drawn } as any);
    });

    it('draws mermaid fences and renders the markdown around them', async () => {
        const text = 'Here is the flow:\n\n```mermaid\ngraph TD\n  A --> B2\n```\n\nThat is **all**.';
        const { container } = render(<MarkdownMessage text={text} />);
        await waitFor(() => expect(container.querySelector('[data-testid="drawn"]')).not.toBeNull());
        await waitFor(() => expect(container.querySelector('strong')?.textContent).toBe('all'));
        expect(container.textContent).toContain('Here is the flow:');
    });

    it('leaves mermaid fences as code when diagrams are off', async () => {
        const { container } = render(<MarkdownMessage text={'```mermaid\ngraph TD\n  A --> B3\n```'} diagrams={false} />);
        await waitFor(() => expect(container.querySelector('pre code')).not.toBeNull());
        expect(container.querySelector('.blue-orange-llm-mermaid')).toBeNull();
        expect(mermaid.render).not.toHaveBeenCalled();
    });
});
