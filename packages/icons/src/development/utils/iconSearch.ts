import type {CatalogIcon} from "../../generated/iconCatalog";

export type IconStyle = "all" | "line" | "fill";

export interface IconFilter {
	query: string;
	style: IconStyle;
	/** A category name, CUSTOM for our own icons, or undefined for everything. */
	category?: string;
}

export interface IconGroup {
	title: string;
	icons: CatalogIcon[];
}

export const CUSTOM = "custom";

const styleOf = (name: string): IconStyle => name.endsWith("-line") ? "line" : name.endsWith("-fill") ? "fill" : "all";

/** The icon without its style: "home-line" and "home-fill" are both "home". */
export const baseName = (name: string): string => name.replace(/-(line|fill)$/, "");

/** Icons that have a single drawing, like the text editor glyphs, belong to both styles. */
const filterIcons = (icons: readonly CatalogIcon[], {style, category}: Omit<IconFilter, "query">): CatalogIcon[] =>
	icons.filter((icon) =>
		(style === "all" || styleOf(icon.name) === "all" || styleOf(icon.name) === style) &&
		(category === undefined || (category === CUSTOM ? icon.custom : icon.category === category)));

/** The words of a query. Accepts a class name from the Remix Icon website too, e.g. "ri-home-line". */
const wordsOf = (query: string): string[] =>
	query.trim().toLowerCase().replace(/^ri-/, "").split(/[\s-]+/).filter(Boolean);

const closeness = (name: string, query: string): number => {
	const base = baseName(name);
	return name === query || base === query ? 0 : base.startsWith(`${query}-`) ? 1 : base.startsWith(query) ? 2 : 3;
};

/**
 * Icons grouped for display: by category while browsing, and while searching with the
 * icons that are named after the query ahead of those that only share a keyword with it.
 */
export const groupIcons = (icons: readonly CatalogIcon[], filter: IconFilter): IconGroup[] => {
	const candidates = filterIcons(icons, filter);
	const words = wordsOf(filter.query);

	if (words.length === 0) {
		const categories = new Map<string, CatalogIcon[]>();
		candidates.forEach((icon) => {
			const members = categories.get(icon.category);
			if (members) {
				members.push(icon);
			} else {
				categories.set(icon.category, [icon]);
			}
		});
		return [...categories]
			.map(([title, members]) => ({title, icons: members}))
			.sort((a, b) => a.title.localeCompare(b.title));
	}

	const named: CatalogIcon[] = [];
	const related: CatalogIcon[] = [];
	candidates.forEach((icon) => {
		if (words.every((word) => icon.name.includes(word))) {
			named.push(icon);
			return;
		}
		const keywords = ` ${icon.keywords} ${icon.category}`.toLowerCase().replace(/,/g, " ");
		if (words.every((word) => icon.name.includes(word) || keywords.includes(` ${word}`))) {
			related.push(icon);
		}
	});
	const query = words.join("-");
	named.sort((a, b) => closeness(a.name, query) - closeness(b.name, query));

	return [{title: "By name", icons: named}, {title: "By keyword", icons: related}].filter(({icons: found}) => found.length > 0);
};
