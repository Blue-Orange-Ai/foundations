import mermaid from 'mermaid';
import { inertCss, makeSvgInert, renderMermaid } from './MermaidRenderer';

vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), render: vi.fn() } }));

describe('inertCss', () => {
    it('keeps same-document and data references', () => {
        const css = 'marker-end: url(#arrow); fill: url("data:image/png;base64,AA")';
        expect(inertCss(css)).toBe(css);
    });

    it('removes network urls, imports and image-sets', () => {
        const out = inertCss('@import "https://x.example/a.css"; .a { background: url(https://x.example/?q=1) } .b { content: image-set("https://x.example/b.png" 1x) }');
        expect(out).not.toContain('x.example');
    });

    it('sees through css escapes and unclosed urls', () => {
        expect(inertCss('.a { background: \\75 rl(https://x.example/q) }')).not.toContain('x.example');
        expect(inertCss('.a { background: url(https://x.example/q')).not.toContain('x.example');
    });
});

describe('makeSvgInert', () => {
    it('strips everything that would load from the network', () => {
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg">' +
            '<style>.n { fill: url(https://x.example/1) } .m { marker-end: url(#arrow) }</style>' +
            '<g style="background:url(https://x.example/2)" filter="url(https://x.example/3)" onclick="alert(1)">' +
            '<image href="https://x.example/4.png"></image><a href="https://x.example/5"><text>t</text></a>' +
            '<use href="#local"></use></g>' +
            '<foreignObject><div><img src="https://x.example/6.png"></div></foreignObject>' +
            '<script>alert(1)</script></svg>';
        const out = makeSvgInert(svg);
        expect(out).not.toContain('x.example');
        expect(out).not.toContain('onclick');
        expect(out).not.toContain('<script');
        expect(out).toContain('url(#arrow)');
        expect(out).toContain('href="#local"');
    });

    it('keeps images when they are allowed', () => {
        const out = makeSvgInert('<svg><image href="https://example.com/a.png"></image></svg>', true);
        expect(out).toContain('https://example.com/a.png');
    });
});

describe('renderMermaid', () => {
    it('draws in strict mode with the CSS options locked, and makes the output inert', async () => {
        vi.mocked(mermaid.render).mockResolvedValue({
            svg: '<svg><style>.a{fill:url(https://x.example/q)}</style><g></g></svg>',
        } as any);
        const svg = await renderMermaid('graph TD\nA-->B', { dark: true });
        expect(svg).not.toContain('x.example');
        const config = vi.mocked(mermaid.initialize).mock.calls[0][0];
        expect(config).toMatchObject({ securityLevel: 'strict', theme: 'dark', startOnLoad: false });
        expect(config.secure).toEqual(expect.arrayContaining(['securityLevel', 'themeCSS', 'fontFamily']));
    });

    it('reuses a finished drawing', async () => {
        vi.mocked(mermaid.render).mockResolvedValue({ svg: '<svg><g></g></svg>' } as any);
        await renderMermaid('graph LR\nX-->Y');
        await renderMermaid('graph LR\nX-->Y');
        expect(mermaid.render).toHaveBeenCalledTimes(1);
    });

    it('rejects with the parse error', async () => {
        vi.mocked(mermaid.render).mockRejectedValue(new Error('Parse error on line 2'));
        await expect(renderMermaid('graph ???')).rejects.toThrow('Parse error on line 2');
    });
});
