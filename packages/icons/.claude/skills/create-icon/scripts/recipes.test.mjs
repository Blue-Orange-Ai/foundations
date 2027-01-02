// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readIcons } from "../../../../scripts/icon-source.mjs";
import { compose, parsePath, toPathData } from "./geometry.mjs";

const upstream = new Map(readIcons().map((icon) => [icon.name, icon.d]));

const markdown = readFileSync(resolve(import.meta.dirname, "../references/recipes.md"), "utf8");
const recipes = [...markdown.matchAll(/```recipes\n(.*?)```/gs)]
	.flatMap(([, block]) => block.trim().split("\n"))
	.map((line) => {
		const [name, steps] = line.split(/:(.*)/);
		return { name, steps: [...steps.matchAll(/"([^"]+)"/g)].map(([, step]) => step) };
	});

const area = (shape) => Math.abs(shape.area);

describe("recipes.md", () => {
	it("is being read", () => expect(recipes.length).toBeGreaterThan(10));

	it.each(recipes)("$name matches the original", ({ name, steps }) => {
		const drawn = parsePath(toPathData(compose(steps)));
		const original = parsePath(upstream.get(name));
		const difference = area(drawn.subtract(original)) + area(original.subtract(drawn));
		// In px² of the 24×24 grid, where a 2px dot is 3.1.
		expect(difference).toBeLessThan(0.3);
	});
});

describe("compose", () => {
	it("writes one dialect: absolute commands, closed outlines", () => {
		expect(toPathData(compose(["rect 11 5 2 14", "rect 5 11 14 2"]))).toMatch(/^(M[\d. ]+([HVLC][\d. ]+)+Z)+$/);
	});

	it("fills holes with solid", () => {
		const drawn = compose(["frame 3 3 18 18 0", "solid"]);
		expect(area(drawn)).toBeCloseTo(324, 3);
	});

	it("explains a step it does not understand", () => {
		expect(() => compose(["blob 1 2"])).toThrow(/Unknown shape in "blob 1 2"/);
		expect(() => compose(["rect 1 2"])).toThrow(/Usage: rect/);
		expect(() => compose(["icon nope"])).toThrow(/no icon named "nope"/);
	});
});
