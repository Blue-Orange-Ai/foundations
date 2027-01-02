import React, { useMemo } from 'react';
import { IconFromClass } from '@blue-orange-ai/foundations-icons';
import {
    Questionnaire,
    QuestionnaireAnswers,
    QuestionnaireItem,
    QuestionnaireProgress,
    QuestionnaireShortcut,
    QuestionnaireSize,
    QUESTIONNAIRE_FREEFORM_UUID,
} from '@blue-orange-ai/foundations-core';

import { AgentRequest, AgentRequestAnswer, AgentRequestOption } from '../../interfaces/AgentProtocol';
import { RequestPart } from '../../interfaces/ChatInterfaces';
import './RequestBlock.css';

interface Props {
    part: RequestPart;
    /** Answer the request; `null` dismisses it. Without it the block is read-only. */
    onRespond?: (requestId: string, answer: AgentRequestAnswer | null) => void;
}

const OPTION_ICONS: Record<string, string> = {
    allow_once: 'ri-check-line',
    allow_always: 'ri-check-double-line',
    reject_once: 'ri-close-line',
    reject_always: 'ri-forbid-line',
};

/** Questionnaire answers → the wire answer (freeform row folded into `text`). */
export const toRequestAnswer = (request: AgentRequest, answers: QuestionnaireAnswers): AgentRequestAnswer => {
    const out: AgentRequestAnswer = { answers: {} };
    for (const question of request.questions) {
        const given = answers[question.id];
        if (!given || given.skipped) {
            out.answers[question.id] = { choices: [] };
            continue;
        }
        const wroteText = given.choices.includes(QUESTIONNAIRE_FREEFORM_UUID) && given.text.trim();
        out.answers[question.id] = {
            choices: given.choices.filter((c) => c !== QUESTIONNAIRE_FREEFORM_UUID),
            ...(wroteText ? { text: given.text.trim() } : {}),
        };
    }
    return out;
};

/** One line saying what was answered, for the collapsed view. */
export const describeRequestAnswer = (request: AgentRequest): string => {
    if (request.status === 'CANCELLED') return request.answer ? 'Answered' : 'No answer given';
    if (request.status === 'PENDING') return 'Waiting for an answer';
    const answer = request.answer;
    if (!answer) return 'Answered';
    const labelOf = (options: AgentRequestOption[], id: string) => options.find((o) => o.id === id)?.label ?? id;
    return request.questions
        .map((q) => {
            const value = answer.answers[q.id];
            if (!value) return null;
            const parts = [...value.choices.map((id) => labelOf(q.options, id)), ...(value.text ? [`“${value.text}”`] : [])];
            if (!parts.length) return null;
            return request.questions.length > 1 ? `${q.header || q.prompt}: ${parts.join(', ')}` : parts.join(', ');
        })
        .filter(Boolean)
        .join(' · ') || 'Skipped';
};

/**
 * A question or approval the agent is waiting on. While PENDING it renders the
 * core Questionnaire (one item per question, the agent's options as choices);
 * once answered it collapses to a single line with the answer.
 */
export const RequestBlock: React.FC<Props> = ({ part, onRespond }) => {
    const { request } = part;
    const isPermission = request.kind === 'PERMISSION';
    const interactive = request.status === 'PENDING' && Boolean(onRespond);
    // One single-choice question: a click is the answer. (Picking the free-text
    // row only opens its field, so that still needs the send button.)
    const single = request.questions.length === 1 && !request.questions[0].multiple;
    // When the title just repeats the only question, label the block instead.
    const title =
        interactive && request.questions.length === 1 && request.questions[0].prompt === request.title
            ? isPermission
                ? 'Permission needed'
                : 'Question'
            : request.title;

    const items = useMemo(
        () =>
            request.questions.map((q) => (
                <QuestionnaireItem
                    key={q.id}
                    uuid={q.id}
                    prompt={q.prompt}
                    description={q.description ?? undefined}
                    multiple={q.multiple}
                    freeform={q.freeform}
                    freeformLabel="Something else"
                    optional={q.optional}
                    choices={q.options.map((o) => ({
                        uuid: o.id,
                        label: o.label,
                        hint: o.description ?? undefined,
                        icon: o.kind ? OPTION_ICONS[o.kind] : undefined,
                    }))}
                />
            )),
        [request.questions],
    );

    const statusIcon =
        request.status === 'PENDING'
            ? isPermission
                ? 'ri-shield-keyhole-line'
                : 'ri-question-line'
            : request.status === 'ANSWERED'
              ? 'ri-checkbox-circle-line'
              : 'ri-indeterminate-circle-line';

    return (
        <div
            className={`blue-orange-llm-request blue-orange-llm-request-${request.status.toLowerCase()}${
                interactive ? ' blue-orange-llm-request-open' : ''
            }`}
            data-testid="llm-request"
        >
            <div className="blue-orange-llm-request-header">
                <IconFromClass icon={statusIcon} className="blue-orange-llm-request-icon" />
                <span className="blue-orange-llm-request-title">{title}</span>
                {!interactive && <span className="blue-orange-llm-request-summary">{describeRequestAnswer(request)}</span>}
            </div>
            {interactive && request.detail && <pre className="blue-orange-llm-request-detail">{request.detail}</pre>}
            {interactive && (
                <Questionnaire
                    size={QuestionnaireSize.SMALL}
                    progress={request.questions.length > 1 ? QuestionnaireProgress.COUNT : QuestionnaireProgress.NONE}
                    shortcut={QuestionnaireShortcut.NUMBER}
                    autoAdvance={single}
                    allowBack
                    submitLabel={isPermission ? 'Confirm' : 'Send answer'}
                    cancelLabel="Dismiss"
                    onCancel={() => onRespond!(request.id, null)}
                    onSubmit={(answers) => onRespond!(request.id, toRequestAnswer(request, answers))}
                >
                    {items}
                </Questionnaire>
            )}
        </div>
    );
};
