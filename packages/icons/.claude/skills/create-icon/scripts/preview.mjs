/**
 * Renders icons side by side as a PNG: large on the pixel grid, then at 48, 24 and 16px,
 * and the 16px version again with its pixels enlarged.
 *
 *   node preview.mjs <output.png> <icon> [<icon> …]
 *
 * Six icons fit on a row. An icon is an .svg file or the name of an icon in this package, so a draft can be
 * looked at next to the icons it has to live with. On the grid, the red square is the
 * 2px margin (20×20 live area) and the blue one the 3px margin (18×18).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { readIcons, readPathData } from "../../../../scripts/icon-source.mjs";

const COLUMNS = 6;
const LARGE = 192;
const CELL_WIDTH = LARGE + 24;
const CELL_HEIGHT = LARGE + 124;

const [output, ...requests] = process.argv.slice(2);
if (!output?.endsWith(".png") || !requests.length) {
	console.error("Usage: node preview.mjs <output.png> <file.svg | icon-name> …");
	process.exit(1);
}

const library = new Map(readIcons().map((icon) => [icon.name, icon.d]));
const icons = requests.map((request) => {
	if (request.endsWith(".svg")) return { label: `${basename(request, ".svg")} (draft)`, d: readPathData(request) };
	if (!library.has(request)) throw new Error(`There is no icon named "${request}".`);
	return { label: request, d: library.get(request) };
});

const grid = Array.from({ length: 25 }, (_, i) =>
	`<path d="M${i} 0V24M0 ${i}H24" stroke="${i % 2 ? "#eeeeee" : "#d4d8e4"}" stroke-width=".05"/>`).join("") +
	'<path d="M2 2H22V22H2Z" fill="none" stroke="#ff5c5c" stroke-width=".08"/>' +
	'<path d="M3 3H21V21H3Z" fill="none" stroke="#5c7cff" stroke-width=".08"/>';

const at = (x, y, size, content) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24">${content}</svg>`;

const PIXELS = 80;

/** What is left of the icon at 16px, magnified. */
function enlarged(x, y, path) {
	const small = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16"><rect width="24" height="24" fill="white"/>${path}</svg>`);
	const png = Buffer.from(small.render().asPng()).toString("base64");
	return `<image x="${x}" y="${y}" width="${PIXELS}" height="${PIXELS}" image-rendering="optimizeSpeed" href="data:image/png;base64,${png}"/>`;
}

const cells = icons.map(({ label, d }, i) => {
	const x = (i % COLUMNS) * CELL_WIDTH + 12;
	const y = Math.floor(i / COLUMNS) * CELL_HEIGHT + 12;
	const path = `<path d="${d}"/>`;
	return at(x, y, LARGE, `${grid}<g fill-opacity=".85">${path}</g>`) +
		`<text x="${x}" y="${y + LARGE + 16}" font-family="sans-serif" font-size="12">${label}</text>` +
		at(x, y + LARGE + 24, 48, path) + at(x + 58, y + LARGE + 36, 24, path) + at(x + 92, y + LARGE + 40, 16, path) +
		enlarged(x + 112, y + LARGE + 24, path);
});

const width = Math.min(icons.length, COLUMNS) * CELL_WIDTH;
const height = Math.ceil(icons.length / COLUMNS) * CELL_HEIGHT;
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="white"/>${cells.join("")}</svg>`;
mkdirSync(dirname(resolve(output)), { recursive: true });
writeFileSync(output, new Resvg(sheet).render().asPng());
console.log(`Wrote ${output}`);
