/**
 * Draws the icons in plain CSS, for code that has no React to render <Icon> with:
 * `<i class="ri-home-line"></i>`. The class names are Remix Icon's, so markup written for
 * its icon font works unchanged.
 *
 * Each icon is a mask over a 1em box filled with the text colour, which is why it takes its
 * size from font-size and its colour from color, as a font's glyph does.
 */

/**
 * The box sits where the Remix font puts its glyphs: 0.85em above the baseline, 0.15em below.
 * Background colours are dropped when printing and replaced in forced-colours mode, and the
 * icon is a background, so both are handled. Clipping matters on a page that also loads the
 * Remix stylesheet: if that one wins, it puts its glyph in the box, and a box that clips
 * keeps its baseline at the bottom edge whatever is inside.
 */
const BOX = [
	'content:""',
	"display:inline-block",
	"width:1em",
	"height:1em",
	"overflow:hidden",
	"vertical-align:-0.15em",
	"background-color:currentColor",
	"-webkit-mask:var(--ri) center/contain no-repeat",
	"mask:var(--ri) center/contain no-repeat",
	"-webkit-print-color-adjust:exact",
	"print-color-adjust:exact",
].join(";");

const selector = (name) => `.ri-${name}::before`;

const svgUrl = (d) =>
	`url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='${d}'/%3E%3C/svg%3E")`;

/** One icon as a single line, which is what lets the command line tool pick icons out of the full sheet. */
const iconRule = ({ name, d }) => `.ri-${name}{--ri:${svgUrl(d)}}`;

/** The size helpers that come with the Remix stylesheet. */
const SIZES = [
	".ri-lg{font-size:1.3333em;line-height:0.75em;vertical-align:-0.0667em}",
	".ri-xl{font-size:1.5em;line-height:0.6666em;vertical-align:-0.075em}",
	".ri-xxs{font-size:0.5em}",
	".ri-xs{font-size:0.75em}",
	".ri-sm{font-size:0.875em}",
	...Array.from({ length: 10 }, (_, i) => `.ri-${i + 1}x{font-size:${i + 1}em}`),
	".ri-fw{text-align:center;width:1.25em}",
];

/**
 * The stylesheet from a list of {name, rule}. The icons are listed by name rather than matched
 * with [class^="ri-"]: a page may still have icons from elsewhere under that prefix, and a
 * catch-all rule would paint those as solid squares.
 */
export function assembleCss(rules, { banner, sizes = false }) {
	const selectors = rules.map(({ name }) => selector(name)).join(",\n");
	return [
		`/* ${banner} */`,
		...(rules.length
			? [
					`${selectors}{${BOX}}`,
					`@media (forced-colors:active){${rules.map(({ name }) => selector(name)).join(",")}{background-color:CanvasText}}`,
				]
			: []),
		...(sizes ? SIZES : []),
		...rules.map(({ rule }) => rule),
		"",
	].join("\n");
}

/** The stylesheet holding every icon given as {name, d}. */
export const iconsToCss = (icons, options) =>
	assembleCss(
		icons.map((icon) => ({ name: icon.name, rule: iconRule(icon) })),
		options,
	);

/** Reads a stylesheet written by iconsToCss back into a map from an icon's name to its rule. */
export const readIconRules = (css) =>
	new Map([...css.matchAll(/^\.ri-([a-z0-9-]+)\{--ri:.*\}$/gm)].map(([rule, name]) => [name, rule]));

const SIZE_HELPER = /^(lg|xl|xxs|xs|sm|fw|\d+x)$/;

/** The icon names that appear as quoted or spaced `ri-` classes in a piece of source code. */
export const findIconNames = (source) =>
	[...source.matchAll(/(?<![\w./-])ri-([a-z0-9]+(?:-[a-z0-9]+)*)(?![\w-])/g)]
		.map(([, name]) => name)
		.filter((name) => !SIZE_HELPER.test(name));
