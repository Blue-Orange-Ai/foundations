import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { DiffView } from './DiffView';
import { ActionBlock } from './ActionBlock';

describe('DiffView', () => {
    it('shows the path, the counts and the changed lines', () => {
        const { container } = render(<DiffView diff={{ path: 'src/a.ts', old_text: 'one\ntwo\n', new_text: 'one\n2\n' }} />);
        expect(screen.getByText('src/a.ts')).toBeInTheDocument();
        expect(screen.getByText('+1')).toBeInTheDocument();
        expect(screen.getByText('−1')).toBeInTheDocument();
        expect(container.querySelector('.blue-orange-llm-diff-del .blue-orange-llm-diff-text')!.textContent).toBe('two');
        expect(container.querySelector('.blue-orange-llm-diff-add .blue-orange-llm-diff-text')!.textContent).toBe('2');
        expect(screen.queryByText('new')).not.toBeInTheDocument();
    });

    it('marks a new file', () => {
        render(<DiffView diff={{ path: 'b.ts', old_text: null, new_text: 'x' }} />);
        expect(screen.getByText('new')).toBeInTheDocument();
    });

    it('cuts long diffs short until asked for the rest', () => {
        const text = Array.from({ length: 50 }, (_, i) => `l${i}`).join('\n');
        const { container } = render(<DiffView diff={{ path: 'c.ts', old_text: null, new_text: text }} maxLines={10} />);
        expect(container.querySelectorAll('.blue-orange-llm-diff-line')).toHaveLength(10);
        fireEvent.click(screen.getByText('Show the whole diff'));
        expect(container.querySelectorAll('.blue-orange-llm-diff-line')).toHaveLength(50);
    });

    it('is shown, open, inside an action that carries diffs', () => {
        const { container } = render(
            <ActionBlock
                part={{
                    type: 'action',
                    id: 'e1',
                    title: 'Edit a.ts',
                    status: 'COMPLETE',
                    actionType: 'WRITE_FILE',
                    diffs: [{ path: 'a.ts', old_text: 'a', new_text: 'b' }],
                } as any}
            />,
        );
        expect(container.querySelector('.blue-orange-llm-diff')).toBeInTheDocument();
        expect(container.querySelector('.blue-orange-llm-action-diffstat')!.textContent).toContain('+1');
    });
});
