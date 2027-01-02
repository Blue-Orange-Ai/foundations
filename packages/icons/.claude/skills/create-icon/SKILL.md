---
name: create-icon
description: Design a new icon in the style of this package's Remix Icon set and add it to @blue-orange-ai/foundations-icons. Use this whenever someone wants an icon that does not exist yet - "make me an icon for X", "we need a deployment icon", "add a fill version of this", "an icon like folder but with a clock", "this icon looks off next to the others" - and whenever an SVG has to be redrawn to match the Remix style, even if they do not mention Remix or this package by name.
---

# Create an icon

Draw icons that nobody can pick out as the new one when they sit in a toolbar beside
Remix originals. That comes from obeying a small, strict geometry and from saying one
thing with very few shapes, so most of the work is choosing the idea and placing it on
the grid. Scripts take care of the outlining.

Run everything from `packages/icons` (after `npm install` at the repo root). Below,
`$SKILL` is `.claude/skills/create-icon`.

## Workflow

1. **Look for it first.** `ls icons/*/* | grep -i <word>`, trying synonyms: a cog is
   `settings`, a bin is `delete-bin`, a bell is `notification`. For an abstract idea,
   search for what it could look like: a pipeline is `flow`, `node`, `route`, `git`. If a
   good match exists, say so rather than adding a near-duplicate. If one comes close,
   carry on, but name it in your answer and say what it does not express.
2. **Choose the metaphor.** One object, recognisable from its silhouette, at most one
   modifier. Write it as a sentence ("a server rack with a clock badge"). If the
   sentence needs two "and"s, drop something. When the layout is not obvious, compose
   three or four rough ones and preview them together; comparing beats imagining.
3. **Look at the neighbours.** Render 4–6 existing icons related by subject, or failing
   that by silhouette (tapered: `flask`; domed: `robot`; on a base: `trophy`), with
   `preview.mjs`, and read the path data of the closest two. They settle most questions
   about proportion, and an existing icon is often the right starting point.
4. **Compose the `-line` version**, then the `-fill` version, in a scratch directory
   (`/tmp/draft` in the examples below).
5. **Preview and check**, next to those neighbours. Fix what you see and repeat; two or
   three rounds is normal.
6. **Add it**: save both files to `icons/custom/<Category>/`, using one of the category
   names in `icons/remix/`, and run `npm run generate`, which validates the files and
   makes the names available to `<Icon>`. `icons/remix/` stays exactly as upstream
   shipped it, so never edit or add files there.

Show the person the preview image along with the result: they asked for a picture.

## The style

The figures in brackets were measured over the 2,900 icons in the set that are not logos.

**Canvas.** 24×24. Body shapes sit on one of these boxes, centred on 12,12:

| Shape | Box | Example |
| --- | --- | --- |
| Circle | 2,2 → 22,22 | `checkbox-circle` |
| Wide | 2,3 → 22,21 | `mail`, `folder`, `calendar` |
| Square | 3,3 → 21,21 | `home`, `dashboard` |
| Tall | 3,2 → 21,22 (or 4,2 → 20,22) | `file`, `lock` |

These differ in size on purpose, so that a circle and a square look equally big. Only
small protrusions (calendar rings, a user's head) go out to 1 or 23, and only badges and
sparkles touch 24.

**Strokes are 2px** (89% of parallel edges). Not 1.5, not 3. Nearby strokes are also 2px
apart or more, since a narrower gap closes up at 16px. 1px gaps appear in a few dense
icons; treat them as a last resort.

**Whole pixels.** Horizontal and vertical edges lie on whole numbers, so a 2px stroke has
its centreline on a whole number too: an edge from 3 to 5 has its centreline at 4. This
is what makes the set crisp (nearly every icon has over 99% of its straight edges on
whole or half pixels).

**Corners.** The outside corner of a body has a 1px radius and the *inside corner is
sharp*. This pairing is the set's signature: it reads as machined rather than bubbly. A
radius of 2 or more is for things that really are round-cornered (a cup, a phone). Only
closed bodies get rounded corners: free-standing bars, bases and lids stay square.

**Ends and joints.** Stroke ends are cut flat, square to the stroke, never rounded.
Ticks, chevrons and arrowheads have sharp mitred points.

**Angles.** Horizontal, vertical, then 45° (13% of edges). Use 30°/60° when the object
demands it, and a slight taper for things that taper, starting and ending on whole pixels.
Curves are circular arcs wherever possible, not freehand beziers.

**Details.** Dots are circles of radius 1–1.5. Text is suggested by 2px bars. Inside a
frame, leave 2px or more between a detail and the frame. Flat front view: no perspective,
no shading, no varying line weight, one colour. Light and signals are short 2px bars or
arcs, 2px clear of their source.

**Line and fill are a pair.** Both versions share the same outer silhouette. In the fill
version the body is solid and the inner details are cut out of it as 2px gaps. Parts that
were bare strokes (a handle, a shackle, legs) stay 2px strokes. Where the line version
has a dividing stroke, the fill version has a 2px gap. If painting the body over loses a
detail that carries meaning, cut it back out. Holes that only show that a shape is outlined, like the 2px hole in a graph node, simply fill in.

**Restraint.** `folder`, `mail` and `lock` are a body and at most two details, and that
is typical. If a detail does not change what the icon means, leave it out.

**Modifiers** always go in the same places. `references/recipes.md` has the exact steps.

| Modifier | Where |
| --- | --- |
| add, check, close on a container (`folder-add`) | centred inside it |
| add, close, settings on anything else (`user-add`, `mail-add`) | bottom right, with the body cut back 2px around it |
| `ai` | 8×8 sparkle top right, body cut back 2px |
| error on something made of parts (`network-error`) | a 5px cross *in place of* the failed part, its connector stopping short |
| `off` | 45° slash from top left to bottom right, 2px gap on its upper right side only |

**Names.** `object-modifier-line` and `object-modifier-fill`: lowercase, hyphenated, the
thing before what happened to it (`server-add-line`, not `add-server-line`). Variants of
one idea are numbered (`home-2-line`). Text-editor glyphs are the one family with no
line/fill pair or suffix (`bold`, `list-check`). Failure is `-error`, caution is
`-warning` with an exclamation mark, and `-close` is the action of dismissing.

## Composing

Remix icons are filled outlines, not strokes. Writing those outlines by hand is how
slightly-wrong icons happen, so describe the drawing and let `compose.mjs` outline it:

```bash
node $SKILL/scripts/compose.mjs /tmp/draft/lock-line.svg \
  "frame 3 10 18 12" "stroke M6 10V9A6 6 0 0 1 18 9V10" "rect 11 14 2 4"
```

Steps run in order, each acting on everything drawn so far. `"shape"` adds, `"- shape"`
cuts away, `"& shape"` keeps only the overlap.

| Shape | Draws |
| --- | --- |
| `rect x y w h [r]` | a solid rectangle; `x y` is its top left corner |
| `frame x y w h [r=1] [t=2]` | an outlined body, measured on the **outside** |
| `circle cx cy r` | a solid disc |
| `ring cx cy r [t=2]` | an outlined circle, `r` measured to the **outside** |
| `polygon [r=1] x1 y1 x2 y2 x3 y3 …` | a solid shape through these corner points, rounded by `r` |
| `outline [r=1] [t=2] x1 y1 x2 y2 x3 y3 …` | the same, outlined; the points are on the **outside**. For houses, towers, anything slanted |
| `line [t=2] x1 y1 x2 y2 …` | a 2px polyline through these **centreline** points: bars, ticks, chevrons |
| `stroke [t=2] <path data>` | the same along any **centreline** path; use `A` for arcs |
| `path <path data>` | a filled outline of your own |
| `icon <name or file.svg>` | an existing icon or a draft of yours, to build on or cut with |
| `sparkle [x=16] [y=1]` | the 8×8 `ai` star |
| `solid` | fills every hole in the drawing so far: the way to a fill silhouette |
| `off` | strikes the drawing through |

Order matters, because every step sees the whole drawing. Cut the clearance around a
badge before adding the badge. To clip a detail to a body, draw the detail first, keep
its overlap with `"& …"`, then add the rest. Use the same points for `outline` in the
line version and `polygon` in the fill version and their silhouettes match by themselves.

Read `references/recipes.md` for steps that rebuild real icons of each family. Start
from one of those when your idea has a container, a badge, a slash or a fill partner.

## Checking

```bash
node $SKILL/scripts/preview.mjs /tmp/draft/preview.png /tmp/draft/server-line.svg /tmp/draft/server-fill.svg database-2-line hard-drive-2-line
node $SKILL/scripts/check.mjs /tmp/draft/server-line.svg /tmp/draft/server-fill.svg
```

Open the PNG and actually look at it. It shows each icon on the grid, then at 48, 24 and
16px, and last the 16px version with its pixels enlarged. Ask:

- Covering the label, would a stranger name the object from the enlarged 16px version?
- Does it look as big and as dark as its neighbours? Adjust by moving edges whole pixels.
- Are any two strokes touching by accident, or nearly touching? Does one poke out past a
  joint? `check.mjs` misses small overshoots.
- Is it centred by eye? Asymmetric objects (a play triangle, a truck) may need a nudge.
- Would removing something make it better?

`check.mjs` reports what is statistically unusual: off-grid edges, hairlines, tight gaps,
odd size or weight, a line and fill whose outer bounds differ. More than a quarter of the
originals draw a note too, so treat each one as a question with a possible good answer,
not as something to silence. A clean report does not mean the icon is good either; only
the picture tells you that.

## Limits

- **No brand logos.** They must match the owner's artwork and are covered by trademarks.
  Ask for the official SVG.
- **Nothing from Remix Icon 4.9 or later.** This package was forked from 4.8.0, the last
  Apache-2.0 release. Later versions are under a licence that forbids use in another icon
  library, so do not copy or trace icons that exist only there. Draw your own from the
  idea instead.
