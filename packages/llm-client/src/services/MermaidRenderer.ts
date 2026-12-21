// ---------------------------------------------------------------------------
// Draws mermaid diagram source to SVG markup.
//
// mermaid is large, so it is loaded the first time a diagram is drawn, never
// at import time: a conversation with no diagram never downloads it.
//
// A diagram comes from a model's reply, and a reply can be steered by whatever
// the model read (a web page, a file, a tool result). So it is drawn with
// mermaid's `strict` security level — labels are sanitized and click handlers
// and links are disabled — the CSS options a diagram's own `%%{init}%%`
// directive could set are locked, and the finished SVG is made inert: anything
// in it that would fetch from the network (a stylesheet `url()`, an `@import`,
// an external `href`) is removed, as such a fetch can carry the conversation
// out without anyone clicking.
// ---------------------------------------------------------------------------

import type { Mermaid, MermaidConfig } from 'mermaid';

export interface MermaidRenderOptions {
    /** Draw with mermaid's dark theme. */
    dark?: boolean;
    /**
     * Keep `<img>`/`<image>` elements that load from another site. Off by
     * default, for the same reason markdown images are.
     */
    allowImages?: boolean;
}

let loading: Promise<Mermaid> | null = null;

const loadMermaid = (): Promise<Mermaid> => {
    if (!loading) {
        loading = import('mermaid').then((module: any) => (module.default || module) as Mermaid);
        // A failed load (e.g. offline chunk fetch) should not stick forever.
        loading.catch(() => {
            loading = null;
        });
    }
    return loading;
};

/** Config keys a diagram's own `%%{init: …}%%` directive may not change. */
const SECURE_KEYS = [
    // mermaid's defaults
    'secure',
    'securityLevel',
    'startOnLoad',
    'maxTextSize',
    'suppressErrorRendering',
    'maxEdges',
    // free-form CSS, which mermaid passes through with any `url()` intact
    'themeCSS',
    'fontFamily',
    'altFontFamily',
];

const configFor = (dark: boolean): MermaidConfig => ({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: dark ? 'dark' : 'default',
    suppressErrorRendering: true,
    secure: SECURE_KEYS,
});

// -- making the SVG inert -----------------------------------------------------

const isLocalReference = (url: string): boolean => {
    const value = url.trim().replace(/^['"]|['"]$/g, '').trim().toLowerCase();
    return value === '' || value.startsWith('#') || value.startsWith('data:');
};

/** Undo CSS escapes (`\75 rl(` is `url(`) so a check sees what the browser sees. */
const unescapeCss = (css: string): string =>
    css
        .replace(/\\([0-9a-f]{1,6})\s?/gi, (_m, hex) => {
            const code = parseInt(hex, 16);
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        })
        .replace(/\\(.)/g, '$1');

/** Remove every way a piece of CSS could fetch from the network. */
export const inertCss = (css: string): string =>
    unescapeCss(css)
        .replace(/@import[^;]*;?/gi, '')
        // An unclosed `url(` still loads, up to the end of the text.
        .replace(/(?:-webkit-)?image-set\s*\([^)]*\)?/gi, 'none')
        .replace(/url\s*\(([^)]*)\)?/gi, (match, target) => (isLocalReference(target) ? match : 'none'));

const URL_ATTRIBUTES = ['href', 'xlink:href', 'src', 'srcset', 'action', 'formaction', 'poster', 'background', 'ping'];
const ALWAYS_REMOVED = 'script, iframe, object, embed, link, audio, video, source, track, meta, base';

/**
 * Strip anything from rendered SVG markup that would load a resource from the
 * network. Same-document references (`url(#arrowhead)`) and `data:` URLs are
 * kept; mermaid draws markers and gradients with them.
 */
export const makeSvgInert = (svg: string, allowImages = false): string => {
    const template = document.createElement('template');
    template.innerHTML = svg;
    const root = template.content;

    root.querySelectorAll(ALWAYS_REMOVED).forEach((el) => el.remove());

    root.querySelectorAll('*').forEach((el) => {
        const tag = el.tagName.toLowerCase();

        if (tag === 'style') {
            el.textContent = inertCss(el.textContent || '');
            return;
        }

        for (const attr of Array.from(el.attributes)) {
            const name = attr.name.toLowerCase();
            if (name.startsWith('on')) {
                el.removeAttribute(attr.name);
            } else if (name === 'style') {
                el.setAttribute(attr.name, inertCss(attr.value));
            } else if (URL_ATTRIBUTES.includes(name)) {
                const image = tag === 'img' || tag === 'image';
                if (!isLocalReference(attr.value) && !(image && allowImages)) {
                    el.removeAttribute(attr.name);
                }
            } else if (/url\s*\(|\\/i.test(attr.value)) {
                // Presentation attributes (fill, filter, mask, …) take url() too.
                const inert = inertCss(attr.value);
                if (inert !== attr.value) el.setAttribute(attr.name, inert);
            }
        }
    });

    return template.innerHTML;
};

// -- rendering ------------------------------------------------------------------

// mermaid keeps its configuration globally, so a theme set for one diagram
// must not leak into another drawn at the same moment: renders run one at a
// time, each with its own initialize().
let queue: Promise<unknown> = Promise.resolve();
let counter = 0;

// Finished diagrams, so remounting a message (switching sessions, a list
// re-render) shows them at once instead of drawing them again.
const CACHE_LIMIT = 64;
const cache = new Map<string, string>();

const remember = (key: string, svg: string) => {
    cache.set(key, svg);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
};

/** A finished drawing of this source, when one is already cached. */
export const cachedMermaidSvg = (code: string, options: MermaidRenderOptions = {}): string | undefined =>
    cache.get(cacheKey(code, options));

const cacheKey = (code: string, options: MermaidRenderOptions) =>
    `${options.dark ? 'dark' : 'light'}|${options.allowImages ? 'img' : 'noimg'}|${code}`;

/**
 * Render mermaid source to inert SVG markup. Rejects with mermaid's parse
 * error when the source is not a valid diagram.
 */
export const renderMermaid = (code: string, options: MermaidRenderOptions = {}): Promise<string> => {
    const key = cacheKey(code, options);
    const hit = cache.get(key);
    if (hit !== undefined) return Promise.resolve(hit);

    const job = queue.then(async () => {
        const mermaid = await loadMermaid();
        mermaid.initialize(configFor(!!options.dark));
        const id = `blue-orange-llm-mermaid-${++counter}`;
        try {
            const { svg } = await mermaid.render(id, code);
            const inert = makeSvgInert(svg, options.allowImages);
            remember(key, inert);
            return inert;
        } finally {
            // mermaid measures text in a scratch element it attaches to the
            // body; on a parse error it can be left behind.
            document.getElementById(id)?.remove();
            document.getElementById(`d${id}`)?.remove();
        }
    });
    queue = job.catch(() => undefined);
    return job;
};
