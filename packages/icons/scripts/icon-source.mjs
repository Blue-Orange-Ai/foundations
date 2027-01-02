import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

/** icons/remix is the untouched upstream fork, icons/custom is ours. */
export const ICONS_DIR = resolve(import.meta.dirname, "../icons");
export const SOURCES = ["remix", "custom"];

const CUSTOM_ICON =
	/^<svg viewBox="0 0 24 24" fill="currentColor" xmlns="http:\/\/www\.w3\.org\/2000\/svg"><path d="[^"]+"\/><\/svg>\n?$/;

/** The path data of an icon. Every icon is exactly one <path> on a 24×24 grid. */
export function readPathData(file) {
	const svg = readFileSync(file, "utf8");
	const shapes = svg.match(/<(path|rect|circle|ellipse|line|polyline|polygon|g|use)\b/g) ?? [];
	const d = svg.match(/<path[^>]*\sd="([^"]+)"/)?.[1];
	if (!svg.includes('viewBox="0 0 24 24"') || shapes.length !== 1 || !d) {
		throw new Error(`${file}: expected a 24×24 viewBox holding a single <path>.`);
	}
	return d;
}

/** Every icon in the package as {name, source, category, file, d}, sorted by name. */
export function readIcons() {
	const icons = new Map();
	for (const source of SOURCES) {
		const sourceDir = join(ICONS_DIR, source);
		if (!existsSync(sourceDir)) continue;
		for (const category of readdirSync(sourceDir, { withFileTypes: true })) {
			if (!category.isDirectory()) continue;
			for (const entry of readdirSync(join(sourceDir, category.name))) {
				if (!entry.endsWith(".svg")) continue;
				const file = join(sourceDir, category.name, entry);
				const name = basename(entry, ".svg");
				if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
					throw new Error(`${file}: icon names are lowercase words joined by hyphens.`);
				}
				if (source === "custom" && !CUSTOM_ICON.test(readFileSync(file, "utf8"))) {
					throw new Error(
						`${file}: custom icons must be <svg viewBox="0 0 24 24" fill="currentColor" ` +
							`xmlns="http://www.w3.org/2000/svg"><path d="…"/></svg> and nothing else.`,
					);
				}
				const existing = icons.get(name);
				if (existing) {
					throw new Error(`Two icons are named "${name}": ${existing.file} and ${file}.`);
				}
				icons.set(name, { name, source, category: category.name, file, d: readPathData(file) });
			}
		}
	}
	return [...icons.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** Upstream's search keywords as a map from an icon's name, without -line or -fill, to a comma separated list. */
export function readKeywords() {
	const { _comment, ...categories } = JSON.parse(readFileSync(join(ICONS_DIR, "remix-tags.json"), "utf8"));
	return new Map(Object.values(categories).flatMap((icons) => Object.entries(icons)));
}
