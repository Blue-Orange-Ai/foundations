# Recipes

Steps for `compose.mjs` that rebuild icons already in the set. `npm test` composes every
line in the blocks below and compares it with the original, so they can be trusted as
patterns. Copy the nearest one and change the subject.

## Bodies

```recipes
checkbox-circle-line: "ring 12 12 10" "line 7.5 11 11 14.5 16.75 8.75"
lock-line: "frame 3 10 18 12" "stroke M6 10V9A6 6 0 0 1 18 9V10" "rect 11 14 2 4"
calendar-line: "frame 2 3 20 18" "rect 3 9 18 2" "rect 7 1 2 6" "rect 15 1 2 6"
user-line: "ring 12 7 6" "stroke M5 22A7 7 0 0 1 19 22"
notification-3-line: "stroke M5 18V10A7 7 0 0 1 19 10V18" "rect 2 17 20 2" "rect 9 21 6 2"
search-line: "ring 11 11 9" "line 17.3 17.3 21.6066 21.6066"
home-line: "outline 3 21 3 9 12 2 21 9 21 21"
arrow-right-line: "line 4 12 18 12" "line 11.5 4.93 18.5858 12 11.5 19.07"
```

Open shapes such as the bell and the user's shoulders end flat on a whole pixel, or run
into another bar. `home-line` shows a body with slanted sides: `outline` takes the outside corner points and
rounds them. The arrow's tip comes from the mitre, which reaches 1.4px past the
last centreline point for a 90° corner.

## Fill partners

The body turns solid, strokes outside it stay strokes, and details are cut out.

```recipes
checkbox-circle-fill: "circle 12 12 10" "- line 7.5 11 11 14.5 16.75 8.75"
lock-fill: "rect 3 10 18 12 1" "stroke M6 10V9A6 6 0 0 1 18 9V10" "- rect 11 14 2 4"
calendar-fill: "rect 2 3 20 18 1" "rect 7 1 2 4" "rect 15 1 2 4" "- rect 0 9 24 2"
home-fill: "polygon 3 21 3 9 12 2 21 9 21 21"
folder-add-fill: "icon folder-fill" "- line 8 13 16 13" "- line 12 9 12 17"
```

In `calendar-fill` the line version's divider has become a 2px gap running right through
the silhouette.

When the line version is already composed, `"icon /tmp/draft/x-line.svg" "solid"` gives
its silhouette in one step, ready for cutting. It also closes holes that should stay open, such as the
space under a lock's shackle, so draw those parts after `solid`.

## Nodes and connectors

For flows, graphs, pipelines and version control. A node is a 6×6 circle or a 6×6 frame,
with a 2px hole in the line version and none in the fill version; 8×8 when there are only
three and nothing else. Connectors are 2px and bend in arcs with a centreline radius of
3 or 4. Draw the connectors first, then the nodes, then cut the holes, so that no
connector shows through a hole.

```recipes
git-commit-line: "line 3 12 21 12" "circle 12 12 4" "- circle 12 12 2"
network-error-line: "rect 3 11 18 2" "rect 11 8 2 4" "rect 6 12 2 4" "rect 16 12 2 2.5" "frame 9 3 6 6" "frame 4 15 6 6" "line 14.5 15.5 19.5 20.5" "line 19.5 15.5 14.5 20.5"
network-error-fill: "rect 3 11 18 2" "rect 11 8 2 4" "rect 6 12 2 4" "rect 16 12 2 2.5" "rect 9 3 6 6 1" "rect 4 15 6 6 1" "line 14.5 15.5 19.5 20.5" "line 19.5 15.5 14.5 20.5"
```

Here the cross stands where the third node would be, and its connector stops short of it.

## Modifier inside a container

An 8px plus, centred in the space inside the container: 12,13 for a folder, whose tab
pushes the centre down, and 12,12 for a symmetrical frame.

```recipes
folder-add-line: "icon folder-line" "line 8 13 16 13" "line 12 9 12 17"
folder-warning-line: "icon folder-line" "rect 11 9 2 5" "rect 11 15 2 2"
```

## Modifier as a badge

Cut a square 2px larger than the badge out of the body, then draw the badge. On a wide
body (2,3 → 22,21) it covers 16,15 → 24,23; on a narrower one, 15,14 → 23,22.

```recipes
mail-add-line: "icon mail-line" "- rect 14 13 10 11" "line 16 19 24 19" "line 20 15 20 23"
user-add-line: "icon user-line" "- rect 14 14 10 10" "line 15 18 23 18" "line 19 14 19 22"
```

For a cross instead of a plus, use the same centre and two 45° lines reaching 2.83px
from it in both directions: around 20,19 that is `"line 17.17 16.17 22.83 21.83"` and
`"line 22.83 16.17 17.17 21.83"`.

## AI sparkle

Cut the top right corner back to x = 14 and y = 11, then add the star.

```recipes
movie-ai-line: "icon movie-line" "- rect 14 0 10 11" "sparkle"
```

## Off

`off` cuts the 2px gap on the upper right of the slash and leaves the other side touching.

```recipes
eye-off-line: "icon eye-line" "off"
```
