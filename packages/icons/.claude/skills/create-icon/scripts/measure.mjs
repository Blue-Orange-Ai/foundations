/** The properties that make an icon look like it belongs, measured from its path. */
import { Resvg } from "@resvg/resvg-js";
import { parsePath } from "./geometry.mjs";

const SCALE = 10;
const MARGIN = 1;
const SIZE = (24 + 2 * MARGIN) * SCALE;

/** A SIZE×SIZE bitmap of the icon with a 1px margin around the 24×24 grid. */
function rasterise(d) {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-MARGIN} ${-MARGIN} ${24 + 2 * MARGIN} ${24 + 2 * MARGIN}" width="${SIZE}" height="${SIZE}"><path d="${d}"/></svg>`;
	const { pixels } = new Resvg(svg, { font: { loadSystemFonts: false } }).render();
	return Uint8Array.from({ length: SIZE * SIZE }, (_, i) => (pixels[i * 4 + 3] > 127 ? 1 : 0));
}

/** Squared distance from every pixel to the nearest pixel holding `target` (Felzenszwalb & Huttenlocher). */
function squaredDistances(bitmap, target) {
	const grid = Float64Array.from(bitmap, (bit) => (bit === target ? 0 : 1e9));
	const sites = new Int32Array(SIZE);
	const bounds = new Float64Array(SIZE + 1);
	const line = new Float64Array(SIZE);
	const pass = (start, step) => {
		for (let i = 0; i < SIZE; i++) line[i] = grid[start + i * step];
		let k = 0;
		sites[0] = 0;
		bounds[0] = -Infinity;
		bounds[1] = Infinity;
		for (let q = 1; q < SIZE; q++) {
			let crossing;
			while ((crossing = (line[q] + q * q - line[sites[k]] - sites[k] ** 2) / (2 * (q - sites[k]))) <= bounds[k]) k--;
			sites[++k] = q;
			bounds[k] = crossing;
			bounds[k + 1] = Infinity;
		}
		k = 0;
		for (let q = 0; q < SIZE; q++) {
			while (bounds[k + 1] < q) k++;
			grid[start + q * step] = (q - sites[k]) ** 2 + line[sites[k]];
		}
	};
	for (let x = 0; x < SIZE; x++) pass(x, SIZE);
	for (let y = 0; y < SIZE; y++) pass(y * SIZE, 1);
	return grid;
}

/** Area, in px² of the 24px grid, that a feature narrower than `width` occupies. */
function areaNarrowerThan(bitmap, width, ink) {
	const reach = ((width / 2) * SCALE) ** 2;
	const core = Uint8Array.from(squaredDistances(bitmap, 1 - ink), (distance) => (distance > reach ? 1 : 0));
	const toCore = squaredDistances(core, 1);
	let lost = 0;
	for (let i = 0; i < bitmap.length; i++) if (bitmap[i] === ink && toCore[i] > reach) lost++;
	return lost / SCALE ** 2;
}

export function measure(d) {
	const shape = parsePath(d);
	const { x, y, width, height } = shape.bounds;
	const bitmap = rasterise(d);

	let straight = 0;
	let onGrid = 0;
	for (const path of shape.children) {
		for (const curve of path.curves) {
			if (!curve.isStraight() || curve.length < 1) continue;
			const { point1: a, point2: b } = curve;
			const coordinate = Math.abs(a.y - b.y) < 0.01 ? a.y : Math.abs(a.x - b.x) < 0.01 ? a.x : undefined;
			if (coordinate === undefined) continue;
			straight += curve.length;
			if (Math.abs(coordinate * 2 - Math.round(coordinate * 2)) < 0.05) onGrid += curve.length;
		}
	}

	const ink = bitmap.reduce((sum, bit) => sum + bit, 0) / SCALE ** 2;

	return {
		left: x, top: y, right: x + width, bottom: y + height, width, height,
		offCentreX: x + width / 2 - 12,
		offCentreY: y + height / 2 - 12,
		/** Share of the 24×24 canvas that is painted. */
		coverage: ink / 576,
		/** Share of the ink that is a stroke of about 2px, as opposed to a hairline or a solid mass. */
		strokeShare: (areaNarrowerThan(bitmap, 2.4, 1) - areaNarrowerThan(bitmap, 1.7, 1)) / ink,
		thinInk: areaNarrowerThan(bitmap, 1.5, 1),
		tightGaps: areaNarrowerThan(bitmap, 0.9, 0),
		/** Share of horizontal and vertical edge length lying on whole or half pixels. */
		gridShare: straight ? onGrid / straight : 1,
	};
}
