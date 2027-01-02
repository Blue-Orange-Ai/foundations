/** Shapes, strokes and boolean operations on the 24×24 icon grid. */
import paper from "paper/dist/paper-core.js";
import { readIcons, readPathData } from "../../../../scripts/icon-source.mjs";

paper.setup(new paper.Size(24, 24));
paper.settings.insertItems = false;

const EPSILON = 1e-4;

export const parsePath = (d) => new paper.CompoundPath({ pathData: d, fillRule: "nonzero" });

const rect = (x, y, w, h, r = 0) => new paper.Path.Rectangle(new paper.Rectangle(x, y, w, h), r);

/* ---- Strokes -------------------------------------------------------------- */

const normalAt = (curve, t) => curve.getNormalAtTime(t);

/** The curves running parallel to `curve` at signed distance `by`, split until accurate. */
function offsetCurve(curve, by, depth = 0) {
	const start = curve.point1.add(normalAt(curve, 0).multiply(by));
	const end = curve.point2.add(normalAt(curve, 1).multiply(by));
	if (curve.isStraight()) return [new paper.Curve(start, null, null, end)];

	// Scaling the handles with the chord is exact for circular arcs.
	const scale = end.getDistance(start) / curve.point2.getDistance(curve.point1);
	const offset = new paper.Curve(start, curve.handle1.multiply(scale), curve.handle2.multiply(scale), end);
	const accurate = [0.25, 0.5, 0.75].every((t) => {
		const expected = curve.getPointAtTime(t).add(normalAt(curve, t).multiply(by));
		return offset.getNearestPoint(expected).getDistance(expected) < 0.005;
	});
	if (accurate || depth > 5) return [offset];
	return [curve.getPart(0, 0.5), curve.getPart(0.5, 1)].flatMap((half) => offsetCurve(half, by, depth + 1));
}

const isCorner = (a, b) => Math.abs(a.getTangentAtTime(1).getDirectedAngle(b.getTangentAtTime(0))) > 0.5;

const sideIntersection = (a, b, by) => {
	const line = (curve, t) => new paper.Line(curve.getPointAtTime(t).add(normalAt(curve, t).multiply(by)), curve.getTangentAtTime(t), true);
	return line(a, 1).intersect(line(b, 0), true);
};

/** One closed outline around a run of curves that has no corners in it, or only straight sides. */
function outlineRun(run, closed, half) {
	const side = (by) => {
		const path = new paper.Path();
		const corners = run.map((curve, i) => {
			const next = run[i + 1] ?? (closed ? run[0] : undefined);
			return next && isCorner(curve, next) ? sideIntersection(curve, next, by) : undefined;
		});
		run.forEach((curve, i) => {
			const previousCorner = corners[i - 1] ?? (i === 0 && closed ? corners[run.length - 1] : undefined);
			for (const [j, piece] of offsetCurve(curve, by).entries()) {
				const from = j === 0 && previousCorner ? previousCorner : piece.point1;
				if (path.isEmpty()) path.add(new paper.Segment(from, null, piece.handle1));
				else path.lastSegment.handleOut = piece.handle1;
				path.add(new paper.Segment(piece.point2, piece.handle2, null));
			}
			if (corners[i]) path.lastSegment.point = corners[i];
		});
		return path;
	};
	const left = side(half);
	const right = side(-half);
	if (closed) {
		left.closePath(1e-3);
		right.closePath(1e-3);
		const [outer, inner] = Math.abs(left.area) > Math.abs(right.area) ? [left, right] : [right, left];
		return outer.subtract(inner);
	}
	right.reverse();
	left.addSegments(right.segments);
	left.closed = true;
	return left;
}

/** Outlines a centreline the way Remix draws strokes: flat caps, mitred corners. */
export function stroke(d, thickness = 2) {
	const half = thickness / 2;
	const source = parsePath(d);
	let result = new paper.Path();
	for (const path of source.children ?? [source]) {
		const curves = path.curves.filter((curve) => curve.length > EPSILON);
		if (!curves.length) throw new Error(`Nothing to stroke in "${d}".`);
		if (curves.every((curve) => curve.isStraight())) {
			result = result.unite(outlineRun(curves, path.closed, half));
			continue;
		}
		// Where a curve meets another segment at a corner, outline both sides of the
		// corner separately and fill the mitre between them.
		const corners = curves.map((curve, i) => {
			const next = curves[i + 1] ?? (path.closed ? curves[0] : undefined);
			return Boolean(next) && isCorner(curve, next);
		});
		if (path.closed && !corners.includes(true)) {
			result = result.unite(outlineRun(curves, true, half));
			continue;
		}
		const first = path.closed ? corners.indexOf(true) + 1 : 0;
		const ordered = [...curves.slice(first), ...curves.slice(0, first)];
		const breaks = [...corners.slice(first), ...corners.slice(0, first)];
		let run = [];
		ordered.forEach((curve, i) => {
			run.push(curve);
			if (!breaks[i] && i < ordered.length - 1) return;
			result = result.unite(outlineRun(run, false, half));
			run = [];
			if (!breaks[i]) return;
			const next = ordered[(i + 1) % ordered.length];
			const turn = curve.getTangentAtTime(1).getDirectedAngle(next.getTangentAtTime(0));
			const outside = normalAt(curve, 1).dot(next.getTangentAtTime(0)) > 0 ? -half : half;
			const tip = Math.abs(turn) < 150 ? sideIntersection(curve, next, outside) : undefined;
			const a = curve.point2.add(normalAt(curve, 1).multiply(outside));
			const b = next.point1.add(normalAt(next, 0).multiply(outside));
			result = result.unite(new paper.Path({ segments: [curve.point2, a, ...(tip ? [tip] : []), b], closed: true }));
		});
	}
	return result;
}

/* ---- Shape language -------------------------------------------------------- */

const SLASH_ANGLE = Math.SQRT1_2;

/** The four-pointed star of Remix's -ai icons, 8×8 with its top left corner at 16,1. */
const SPARKLE =
	"M20.7134 8.12811L20.4668 8.69379C20.2864 9.10792 19.7136 9.10792 19.5331 8.69379L19.2866 8.12811C18.8471 7.11947 18.0555 6.31641 17.0677 5.87708L16.308 5.53922C15.8973 5.35653 15.8973 4.75881 16.308 4.57612L17.0252 4.25714C18.0384 3.80651 18.8442 2.97373 19.2761 1.93083L19.5293 1.31953C19.7058 0.893489 20.2942 0.893489 20.4706 1.31953L20.7238 1.93083C21.1558 2.97373 21.9616 3.80651 22.9748 4.25714L23.6919 4.57612C24.1027 4.75881 24.1027 5.35653 23.6919 5.53922L22.9323 5.87708C21.9445 6.31641 21.1529 7.11947 20.7134 8.12811Z";

const numbers = (text, min, max, usage) => {
	const values = text.split(/[\s,]+/).filter(Boolean).map(Number);
	if (values.some(Number.isNaN) || values.length < min || values.length > max) throw new Error(`Usage: ${usage}`);
	return values;
};

/** Splits leading "t=2"-style options from the numbers after them. */
const options = (text, defaults) => {
	const values = { ...defaults };
	const rest = text.replace(/^(?:([a-z])=([\d.]+)\s+)+/, (all) => {
		for (const [, key, value] of all.matchAll(/([a-z])=([\d.]+)/g)) {
			if (!(key in defaults)) throw new Error(`Unknown option "${key}=". Options here: ${Object.keys(defaults).map((name) => `${name}=`).join(", ")}`);
			values[key] = Number(value);
		}
		return "";
	});
	return { ...values, rest };
};

/** A polygon whose corners are rounded with circular arcs of radius r. */
function polygon(values, r) {
	const points = [];
	for (let i = 0; i < values.length; i += 2) points.push(new paper.Point(values[i], values[i + 1]));
	const path = new paper.Path({ closed: true });
	points.forEach((corner, i) => {
		const toPrevious = points.at(i - 1).subtract(corner).normalize();
		const toNext = points[(i + 1) % points.length].subtract(corner).normalize();
		const angle = Math.acos(toPrevious.dot(toNext));
		if (!r || Math.PI - angle < 0.01) return path.add(corner);
		const inset = r / Math.tan(angle / 2);
		const handle = (4 / 3) * Math.tan((Math.PI - angle) / 4) * r;
		path.add(new paper.Segment(corner.add(toPrevious.multiply(inset)), null, toPrevious.multiply(-handle)));
		path.add(new paper.Segment(corner.add(toNext.multiply(inset)), toNext.multiply(-handle), null));
	});
	return path;
}

const SHAPES = {
	rect: (text) => rect(...numbers(text, 4, 5, "rect x y width height [radius=0]")),
	frame: (text) => {
		const [x, y, w, h, r = 1, t = 2] = numbers(text, 4, 6, "frame x y width height [radius=1] [thickness=2]");
		return rect(x, y, w, h, r).subtract(rect(x + t, y + t, w - 2 * t, h - 2 * t, Math.max(0, r - t)));
	},
	circle: (text) => {
		const [x, y, r] = numbers(text, 3, 3, "circle cx cy radius");
		return new paper.Path.Circle(new paper.Point(x, y), r);
	},
	ring: (text) => {
		const [x, y, r, t = 2] = numbers(text, 3, 4, "ring cx cy outerRadius [thickness=2]");
		const centre = new paper.Point(x, y);
		return new paper.Path.Circle(centre, r).subtract(new paper.Path.Circle(centre, r - t));
	},
	polygon: (text) => {
		const { r, rest } = options(text, { r: 1 });
		return polygon(numbers(rest, 6, 200, "polygon [r=1] x1 y1 x2 y2 x3 y3 …"), r);
	},
	outline: (text) => {
		const { r, t, rest } = options(text, { r: 1, t: 2 });
		const values = numbers(rest, 6, 200, "outline [r=1] [t=2] x1 y1 x2 y2 x3 y3 …");
		const sharp = polygon(values, 0);
		const inside = sharp.subtract(stroke(sharp.pathData, 2 * t));
		return polygon(values, r).subtract(inside);
	},
	line: (text) => {
		const { t, rest } = options(text, { t: 2 });
		const values = numbers(rest, 4, 200, "line [t=2] x1 y1 x2 y2 [x3 y3 …]");
		return stroke(values.reduce((d, value, i) => d + (i % 2 ? " " : i ? "L" : "M") + value, ""), t);
	},
	stroke: (text) => {
		const { t, rest } = options(text, { t: 2 });
		return stroke(rest, t);
	},
	sparkle: (text) => {
		const [x = 16, y = 1] = numbers(text, 0, 2, "sparkle [x=16] [y=1]");
		const star = parsePath(SPARKLE);
		star.translate(new paper.Point(x - 16, y - 1));
		return star;
	},
	path: (text) => parsePath(text),
	icon: (text) => {
		const request = text.trim();
		if (request.endsWith(".svg")) return parsePath(readPathData(request));
		const icon = readIcons().find(({ name }) => name === request);
		if (!icon) throw new Error(`There is no icon named "${request}".`);
		return parsePath(icon.d);
	},
};

/**
 * Builds an icon from a list of steps, each applied to everything before it:
 *   "<shape>" adds, "- <shape>" cuts away, "& <shape>" keeps only the overlap,
 *   "solid" fills every hole in the drawing, "off" strikes the drawing through.
 */
export function compose(steps) {
	let drawing = new paper.Path();
	for (const step of steps) {
		const [, operator, name, text] = step.trim().match(/^([-+&]?)\s*([a-z]+)\s*(.*)$/s) ?? [];
		if (name === "solid") {
			drawing = (drawing.children ?? [drawing]).reduce((all, path) => {
				const filled = path.clone();
				filled.clockwise = true;
				return all.unite(filled);
			}, new paper.Path());
			continue;
		}
		if (name === "off") {
			// The slash touches the drawing on its lower left and clears it by 2px on its upper right.
			const band = (from, to) => {
				const along = [-4, 28];
				const at = (t, across) => [t + across * SLASH_ANGLE, t - across * SLASH_ANGLE];
				return new paper.Path({ segments: [at(along[0], from), at(along[1], from), at(along[1], to), at(along[0], to)], closed: true });
			};
			drawing = drawing.subtract(band(-1, 3)).unite(stroke("M2.10051 2.10051L21.89949 21.89949"));
			continue;
		}
		if (!SHAPES[name]) throw new Error(`Unknown shape in "${step}". Shapes: ${Object.keys(SHAPES).join(", ")}, solid, off.`);
		const shape = SHAPES[name](text);
		if (operator === "-") drawing = drawing.subtract(shape);
		else if (operator === "&") drawing = drawing.intersect(shape);
		else drawing = drawing.unite(shape);
	}
	return drawing;
}

/* ---- Output ---------------------------------------------------------------- */

const round = (value) => {
	const half = Math.round(value * 2) / 2;
	const snapped = Math.abs(value - half) < 0.002 ? half : value;
	return String(Number(snapped.toFixed(4)));
};

const point = ({ x, y }) => `${round(x)} ${round(y)}`;

/** Path data in Remix's own dialect: absolute M, H, V, L, C and Z, in one string. */
export function toPathData(item) {
	return (item.children ?? [item])
		.filter((path) => path.segments?.length > 1 && Math.abs(path.area) > 0.01)
		.map((path) => {
			const clean = path.clone();
			clean.closed = true;
			for (const curve of [...clean.curves]) {
				if (curve.length < 0.005 && clean.segments.length > 2) curve.segment2.remove();
			}
			// Boolean operations leave points in the middle of straight edges.
			for (const segment of [...clean.segments]) {
				const { previous, next } = segment;
				if (!previous || !next || clean.segments.length < 4) continue;
				const into = segment.point.subtract(previous.point);
				const out = next.point.subtract(segment.point);
				if (previous.curve?.isStraight() && segment.curve?.isStraight() && into.dot(out) > 0 &&
					Math.abs(into.normalize().cross(out.normalize())) < 1e-4) segment.remove();
			}
			let d = `M${point(clean.firstSegment.point)}`;
			clean.curves.forEach((curve, i) => {
				const { point1, point2 } = curve;
				if (!curve.isStraight()) {
					d += `C${point(point1.add(curve.handle1))} ${point(point2.add(curve.handle2))} ${point(point2)}`;
				} else if (i < clean.curves.length - 1) {
					if (round(point1.y) === round(point2.y)) d += `H${round(point2.x)}`;
					else if (round(point1.x) === round(point2.x)) d += `V${round(point2.y)}`;
					else d += `L${point(point2)}`;
				}
			});
			return `${d}Z`;
		})
		.join("");
}

export const toSvg = (d) =>
	`<svg viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>\n`;
