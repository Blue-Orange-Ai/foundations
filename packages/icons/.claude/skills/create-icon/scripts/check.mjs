/**
 * Compares icons with what is normal for the Remix set.
 *
 *   node check.mjs <icon> [<icon> …]
 *
 * An icon is an .svg file or the name of an icon in this package. The limits are the
 * outer few percent of the upstream icons (logos excluded), so a note means "unusual
 * here", not "wrong": more than a quarter of the upstream icons draw one. When both the -line
 * and the -fill of an icon are given, their outlines are compared as well.
 */
import { basename } from "node:path";
import { readIcons, readPathData } from "../../../../scripts/icon-source.mjs";
import { measure } from "./measure.mjs";

export function review(name, d) {
	const m = measure(d);
	const isFill = name.endsWith("-fill");
	const isLine = name.endsWith("-line");
	const notes = [];
	const note = (when, text) => when && notes.push(text);
	const px = (value) => `${Number(value.toFixed(2))}px`;
	const percent = (value) => `${Math.round(value * 100)}%`;

	note(Math.min(m.left, m.top) < -0.01 || Math.max(m.right, m.bottom) > 24.01, "Runs off the 24×24 canvas and will be clipped.");
	note(Math.min(m.left, m.top) < 0.9 || Math.max(m.right, m.bottom) > 23.1,
		`Comes within 1px of the canvas edge (x ${px(m.left)}–${px(m.right)}, y ${px(m.top)}–${px(m.bottom)}). Normal for badges and sparkles only.`);
	note(Math.max(m.width, m.height) < 16, `Small: ${px(m.width)} × ${px(m.height)}. Most icons fill 18–20px in at least one direction.`);
	note(Math.abs(m.offCentreX) > 1.05 || Math.abs(m.offCentreY) > 1.05, `Off centre by ${px(m.offCentreX)} across and ${px(m.offCentreY)} down.`);
	note(m.gridShare < 0.9, `Only ${percent(m.gridShare)} of the horizontal and vertical edges lie on whole or half pixels, so it will blur at 24px.`);
	note(m.thinInk > 3.5, `${m.thinInk.toFixed(1)}px² of ink is thinner than 1.5px.`);
	note(m.tightGaps > 1.1, `${m.tightGaps.toFixed(1)}px² of background is squeezed into gaps under 1px, which close up at 16px.`);
	note(isLine && m.strokeShare < 0.6, `Only ${percent(m.strokeShare)} of the ink is a 2px stroke (usual: 77–93%).`);
	const [light, heavy] = isFill ? [0.1, 0.57] : [0.1, 0.36];
	note(m.coverage < light, `Light: paints ${percent(m.coverage)} of the canvas.`);
	note(m.coverage > heavy, `Heavy: paints ${percent(m.coverage)} of the canvas.`);
	return notes;
}

function comparePair(line, fill) {
	const a = measure(line), b = measure(fill);
	return ["left", "top", "right", "bottom"]
		.filter((side) => Math.abs(a[side] - b[side]) > 0.5)
		.map((side) => `The fill and line versions end at different places on the ${side} (${a[side].toFixed(1)} and ${b[side].toFixed(1)}).`);
}

if (process.argv[1] === import.meta.filename) {
	const requests = process.argv.slice(2);
	if (!requests.length) {
		console.error("Usage: node check.mjs <file.svg | icon-name> …");
		process.exit(1);
	}
	const library = new Map(readIcons().map((icon) => [icon.name, icon.d]));
	const icons = new Map();
	for (const request of requests) {
		const isFile = request.endsWith(".svg");
		if (!isFile && !library.has(request)) throw new Error(`There is no icon named "${request}".`);
		icons.set(basename(request, ".svg"), isFile ? readPathData(request) : library.get(request));
	}
	for (const [name, d] of icons) {
		const notes = review(name, d);
		const fill = icons.get(name.replace(/-line$/, "-fill"));
		if (name.endsWith("-line") && fill) notes.push(...comparePair(d, fill));
		console.log(notes.length ? `${name}\n${notes.map((text) => `  - ${text}`).join("\n")}` : `${name}: nothing unusual`);
	}
}
