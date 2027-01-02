import { describe, expect, it } from "vitest";
import { assembleCss, findIconNames, iconsToCss, readIconRules } from "./icon-css.mjs";
import { readIcons } from "./icon-source.mjs";

const icons = readIcons();
const css = iconsToCss(icons, { banner: "test", sizes: true });

describe("the icon stylesheet", () => {
	it("holds every icon, with its path intact", () => {
		const rules = readIconRules(css);
		expect(rules.size).toBe(icons.length);
		for (const { name, d } of icons) {
			const svg = decodeURIComponent(rules.get(name).match(/url\("data:image\/svg\+xml,(.*)"\)/)[1]);
			expect(svg).toBe(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='${d}'/></svg>`);
		}
	});

	it("never matches ri- classes in general, which would paint icons it does not hold as squares", () => {
		expect(css).not.toMatch(/\[class/);
	});

	it("can be cut down to a few icons", () => {
		const rules = readIconRules(css);
		const subset = assembleCss(["add-line"].map((name) => ({ name, rule: rules.get(name) })), { banner: "test" });

		expect([...readIconRules(subset).keys()]).toEqual(["add-line"]);
		expect(subset).toContain(".ri-add-line::before{content:");
		expect(subset).not.toContain(".ri-lg");
	});
});

describe("findIconNames", () => {
	it.each([
		[`icon: "ri-add-line"`, ["add-line"]],
		["`<i class='ri-h-1 spin'></i>`", ["h-1"]],
		[`el.className = "toolbar ri-24-hours-fill"`, ["24-hours-fill"]],
		[`"<i class=\\"ri-close-line\\"></i>"`, ["close-line"]],
		[`"ri-robot-2-line ri-lg"`, ["robot-2-line"]],
		[`.my-ri-add-line`, []],
		[`"ri-"`, []],
	])("reads %s", (source, names) => {
		expect(findIconNames(source)).toEqual(names);
	});
});
