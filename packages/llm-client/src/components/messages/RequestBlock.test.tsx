import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { AgentRequest } from '../../interfaces/AgentProtocol';
import { describeRequestAnswer, RequestBlock } from './RequestBlock';

const permission: AgentRequest = {
    id: 'r1',
    kind: 'PERMISSION',
    title: 'Run npm install',
    detail: 'npm install',
    status: 'PENDING',
    questions: [
        {
            id: 'decision',
            prompt: 'Run npm install',
            options: [
                { id: 'allow', label: 'Allow', kind: 'allow_once' },
                { id: 'deny', label: 'Deny', kind: 'reject_once' },
            ],
        },
    ],
};

const questions: AgentRequest = {
    id: 'r2',
    kind: 'QUESTION',
    title: 'A few questions',
    status: 'PENDING',
    questions: [
        { id: 'q0', prompt: 'Which colour?', options: [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }] },
        { id: 'q1', prompt: 'Anything else?', options: [{ id: 'none', label: 'Nothing' }], freeform: true },
    ],
};

describe('RequestBlock', () => {
    it('answers a permission with one click', async () => {
        const onRespond = vi.fn();
        render(<RequestBlock part={{ type: 'request', request: permission }} onRespond={onRespond} />);
        expect(screen.getAllByText('Run npm install').length).toBeGreaterThan(0);
        expect(screen.getByText('npm install')).toBeInTheDocument();
        fireEvent.click(screen.getByText('Allow'));
        await waitFor(() => expect(onRespond).toHaveBeenCalledWith('r1', { answers: { decision: { choices: ['allow'] } } }));
    });

    it('walks through several questions and folds the free text into the answer', async () => {
        const onRespond = vi.fn();
        render(<RequestBlock part={{ type: 'request', request: questions }} onRespond={onRespond} />);
        expect(screen.getByText('Question 1 of 2')).toBeInTheDocument();
        fireEvent.click(screen.getByText('Blue'));
        fireEvent.click(screen.getByText('Next'));
        fireEvent.click(screen.getByText('Something else'));
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'make it bold' } });
        fireEvent.click(screen.getByText('Send answer'));
        expect(onRespond).toHaveBeenCalledWith('r2', {
            answers: { q0: { choices: ['blue'] }, q1: { choices: [], text: 'make it bold' } },
        });
    });

    it('can be dismissed', () => {
        const onRespond = vi.fn();
        render(<RequestBlock part={{ type: 'request', request: questions }} onRespond={onRespond} />);
        fireEvent.click(screen.getByText('Dismiss'));
        expect(onRespond).toHaveBeenCalledWith('r2', null);
    });

    it('collapses to a summary once answered, and is read-only without a handler', () => {
        const answered: AgentRequest = { ...questions, status: 'ANSWERED', answer: { answers: { q0: { choices: ['red'] }, q1: { choices: [], text: 'bold' } } } };
        expect(describeRequestAnswer(answered)).toBe('Which colour?: Red · Anything else?: “bold”');
        const { rerender } = render(<RequestBlock part={{ type: 'request', request: answered }} onRespond={vi.fn()} />);
        expect(screen.queryByText('Send answer')).not.toBeInTheDocument();
        rerender(<RequestBlock part={{ type: 'request', request: permission }} />);
        expect(screen.getByText('Waiting for an answer')).toBeInTheDocument();
        expect(screen.queryByText('Allow')).not.toBeInTheDocument();
    });
});
