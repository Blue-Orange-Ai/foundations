import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@blue-orange-ai/foundations-icons';
import { SimpleTooltip } from '@blue-orange-ai/foundations-core';

import { cachedMermaidSvg, renderMermaid } from '../../services/MermaidRenderer';
import './MermaidDiagram.css';

interface Props {
    /** The mermaid source, without its ``` fences. */
    code: string;
    /**
     * Whether the source is whole. While a reply streams in, an open fence is
     * shown as source with a "drawing" note and drawn once it closes.
     */
    complete?: boolean;
    /** Keep images from other sites in the drawing; off for model output. */
    allowImages?: boolean;
    /**
     * Force mermaid's dark (true) or light (false) theme. By default the theme
     * follows the core `.dark` class on an ancestor.
     */
    dark?: boolean;
}

type State =
    | { status: 'pending' }
    | { status: 'ready'; svg: string }
    | { status: 'error'; message: string };

const errorMessage = (error: unknown): string => {
    const text = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    // mermaid's parse errors carry a multi-line caret diagram; the first line
    // says what went wrong.
    return (text.split('\n').find((line) => line.trim()) || 'The diagram could not be drawn.').trim();
};

/**
 * Draws a mermaid diagram from a model's reply, with a small toolbar to see
 * the source, copy it, or download the drawing as SVG. Source that is not a
 * valid diagram falls back to showing the code with mermaid's error.
 */
export const MermaidDiagram: React.FC<Props> = ({ code, complete = true, allowImages = false, dark }) => {
    const ref = useRef<HTMLElement>(null);
    const [isDark, setIsDark] = useState<boolean>(!!dark);
    const [state, setState] = useState<State>(() => {
        const svg = complete ? cachedMermaidSvg(code, { dark: !!dark, allowImages }) : undefined;
        return svg !== undefined ? { status: 'ready', svg } : { status: 'pending' };
    });
    const [showSource, setShowSource] = useState(false);
    const [copied, setCopied] = useState(false);

    // Follow the core `.dark` convention unless the theme was given.
    useLayoutEffect(() => {
        if (dark !== undefined) {
            setIsDark(dark);
            return;
        }
        const read = () => setIsDark(!!ref.current?.closest('.dark'));
        read();
        if (typeof MutationObserver === 'undefined') return;
        const observer = new MutationObserver(read);
        // The `.dark` class can sit on any ancestor; class changes on the
        // root elements are where apps toggle it.
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'], subtree: true });
        return () => observer.disconnect();
    }, [dark]);

    useEffect(() => {
        if (!complete) {
            setState({ status: 'pending' });
            return;
        }
        if (!code.trim()) {
            setState({ status: 'error', message: 'The diagram is empty.' });
            return;
        }
        let cancelled = false;
        renderMermaid(code, { dark: isDark, allowImages }).then(
            (svg) => !cancelled && setState({ status: 'ready', svg }),
            (error) => !cancelled && setState({ status: 'error', message: errorMessage(error) }),
        );
        return () => {
            cancelled = true;
        };
    }, [code, complete, isDark, allowImages]);

    const copy = () => {
        navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        });
    };

    const download = () => {
        if (state.status !== 'ready') return;
        const blob = new Blob([state.svg], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'diagram.svg';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
    };

    const source = (
        <pre className="blue-orange-llm-mermaid-source">
            <code>{code}</code>
        </pre>
    );

    return (
        <figure ref={ref} className={`blue-orange-llm-mermaid blue-orange-llm-mermaid-${state.status}`}>
            <div className="blue-orange-llm-mermaid-toolbar">
                <span className="blue-orange-llm-mermaid-label">
                    <Icon icon="flow-chart" /> Diagram
                </span>
                <div className="blue-orange-llm-mermaid-actions">
                    {state.status === 'ready' && (
                        <SimpleTooltip label={showSource ? 'Show diagram' : 'Show source'}>
                            <button
                                type="button"
                                className="blue-orange-llm-icon-btn"
                                aria-label={showSource ? 'Show diagram' : 'Show source'}
                                aria-pressed={showSource}
                                onClick={() => setShowSource((v) => !v)}
                            >
                                <Icon icon={showSource ? 'image-line' : 'code-s-slash-line'} />
                            </button>
                        </SimpleTooltip>
                    )}
                    <SimpleTooltip label={copied ? 'Copied' : 'Copy source'}>
                        <button type="button" className="blue-orange-llm-icon-btn" aria-label="Copy source" onClick={copy}>
                            <Icon icon={copied ? 'check-line' : 'clipboard-line'} />
                        </button>
                    </SimpleTooltip>
                    {state.status === 'ready' && (
                        <SimpleTooltip label="Download SVG">
                            <button type="button" className="blue-orange-llm-icon-btn" aria-label="Download SVG" onClick={download}>
                                <Icon icon="download-2-line" />
                            </button>
                        </SimpleTooltip>
                    )}
                </div>
            </div>

            {state.status === 'pending' && (
                <>
                    <div className="blue-orange-llm-mermaid-note" role="status">
                        <Icon icon="loader-4-line" className="blue-orange-llm-mermaid-spin" /> Drawing diagram…
                    </div>
                    {source}
                </>
            )}

            {state.status === 'error' && (
                <>
                    <div className="blue-orange-llm-mermaid-note blue-orange-llm-mermaid-error" role="alert">
                        <Icon icon="error-warning-line" /> Couldn’t draw this diagram: {state.message}
                    </div>
                    {source}
                </>
            )}

            {state.status === 'ready' &&
                (showSource ? (
                    source
                ) : (
                    <div
                        className="blue-orange-llm-mermaid-canvas"
                        role="img"
                        aria-label="Diagram"
                        // Drawn in strict mode and stripped of anything that
                        // loads from the network — see MermaidRenderer.
                        // eslint-disable-next-line react/no-danger
                        dangerouslySetInnerHTML={{ __html: state.svg }}
                    />
                ))}
        </figure>
    );
};
