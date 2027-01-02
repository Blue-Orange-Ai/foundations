/**
 * Draws an icon out of shapes and writes it as a Remix-style outline.
 *
 *   node compose.mjs <output.svg> "<step>" ["<step>" …]
 *
 * Steps are described in SKILL.md.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { compose, toPathData, toSvg } from "./geometry.mjs";

const [output, ...steps] = process.argv.slice(2);
if (!output?.endsWith(".svg") || !steps.length) {
	console.error('Usage: node compose.mjs <output.svg> "frame 3 3 18 18" "- rect 11 0 2 8" …');
	process.exit(1);
}

const d = toPathData(compose(steps));
if (!d) {
	console.error("Nothing is left of the drawing after these steps.");
	process.exit(1);
}
mkdirSync(dirname(resolve(output)), { recursive: true });
writeFileSync(output, toSvg(d));
console.log(d);
