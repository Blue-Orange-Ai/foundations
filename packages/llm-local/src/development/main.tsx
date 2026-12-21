// Dev page (not part of the library build): the stock llm-client <Assistant />
// running against the local agent host the Vite dev server started.

import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import 'remixicon/fonts/remixicon.css';
import 'katex/dist/katex.min.css';
import '@blue-orange-ai/foundations-core/dist/style.css';
import '@blue-orange-ai/foundations-llm-client/dist/style.css';
import { Assistant, LlmAgentProvider } from '@blue-orange-ai/foundations-llm-client';

import { useLocalAgentTransport } from '../client/useLocalAgentTransport';
import './dev.css';

const LocalChat: React.FC<{ url: string; cwd: string }> = ({ url, cwd }) => {
    const transport = useLocalAgentTransport({ url, cwd });
    if (!transport) return null;
    return (
        <LlmAgentProvider
            transport={transport}
            sessionNamespace="blue-orange-llm-local-sessions"
            welcome={{
                appName: 'Local agents',
                title: 'What should we build?',
                subtitle: `Claude Code / Codex running in ${cwd}`,
            }}
            suggestions={[
                { label: 'Summarise this project', icon: 'ri-folder-open-line' },
                { label: 'Find and explain the entry point', icon: 'ri-search-line' },
            ]}
        >
            <Assistant />
        </LlmAgentProvider>
    );
};

const DevApp = () => {
    const [info, setInfo] = useState<{ url: string; cwd: string } | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        fetch('/__llm-local')
            .then((r) => r.json())
            .then(setInfo)
            .catch((e) => setError(String(e)));
    }, []);
    if (error) return <pre>{error}</pre>;
    if (!info) return null;
    return <LocalChat url={info.url} cwd={info.cwd} />;
};

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <DevApp />
    </React.StrictMode>,
);
