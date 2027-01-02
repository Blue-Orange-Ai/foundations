/** Writes dist/icons.css, every icon as a CSS class. Runs after vite build, which empties dist/. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { iconsToCss } from "./icon-css.mjs";
import { readIcons } from "./icon-source.mjs";

const DIST = resolve(import.meta.dirname, "../dist");
const BANNER =
	"@blue-orange-ai/foundations-icons. Includes Remix Icon 4.8.0, Copyright Remix Design, Apache License 2.0.";

const icons = readIcons();
mkdirSync(DIST, { recursive: true });
writeFileSync(join(DIST, "icons.css"), iconsToCss(icons, { banner: BANNER, sizes: true }));
console.log(`Wrote ${icons.length} icons to dist/icons.css.`);
