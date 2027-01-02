# @blue-orange-ai/foundations-icons

3,188 icons, each drawn by name with one React component. The set is a fork of
[Remix Icon](https://remixicon.com) 4.8.0, plus any icons of our own. The package
includes a Claude skill that designs new icons in the same style.

## Install

```bash
npm install @blue-orange-ai/foundations-icons
```

Import the stylesheet once in your app. It lines icons up with the text beside them:

```ts
import '@blue-orange-ai/foundations-icons/dist/style.css';
```

## Usage

```tsx
import { Icon } from '@blue-orange-ai/foundations-icons';

<Icon icon="home-line" />
<Icon icon="home-fill" width="32px" height="32px" color="#ff6600" />
<button><Icon icon="delete-bin-line" title="Delete page" /></button>
```

| Prop | Default | Purpose |
| --- | --- | --- |
| `icon` | — | Name of the icon. Typed, so the editor completes it and a typo fails the build |
| `width`, `height` | `1em` | Any CSS length. Give one and the other follows |
| `color` | `currentColor` | A hex colour, or any other CSS colour |
| `title` | — | Describes the icon to screen readers. Without it the icon is hidden from them as decoration |

Every other `<svg>` prop (`className`, `style`, `onClick`, …) is passed through.

Names are the ones on [remixicon.com](https://remixicon.com) without the `ri-` prefix:
`ri-home-line` is `home-line`. Most icons come as a `-line` and a `-fill` version. The
website shows the latest Remix Icon release, so about 40 of the newest icons there are
not in this package. To find one that is, run `npm start` and use the
[icon browser](#icon-browser).

### Names only known at run time

`<Icon>` takes checked names. For a string prop or saved data use `<IconFromClass>`, which
also accepts Remix Icon class names and keeps any other classes:

```tsx
<IconFromClass icon={props.icon} />          // "home-line" or "ri-home-line"
<IconFromClass icon="ri-loader-4-line spin" />
```

The string `icon` props of the foundations components go through it, so both forms work there.

## Without React

`dist/icons.css` draws every icon as a CSS class, with the names the Remix font uses:

```ts
import '@blue-orange-ai/foundations-icons/dist/icons.css';
```

```html
<i class="ri-home-line"></i>
```

Size and colour follow `font-size` and `color`. It replaces `remixicon/fonts/remixicon.css`,
and the two can be loaded together while an app moves over. Load it where icons are written as
HTML: markup passed to the graph, map or block editor, values saved by core's `IconSelector`,
and React rendered to static HTML, where `<Icon>` has no chance to fetch its drawing.

The file is 2.2 MB (about 500 KB gzipped). For a library, or any fixed set of icons, write a
stylesheet with only those the source mentions as `ri-` classes:

```bash
npx --package @blue-orange-ai/foundations-icons foundations-icons css --out icons.css src
```

`--icon <name>` adds one that is not in the source. Names have to appear there in full; one
that does not exist fails the command.

The `primitives` packages are built this way and commit the result. That is deliberate:
foundations depends on primitives, so primitives must not depend on a foundations package.

## Loading

As in Blueprint, icons are not part of your main bundle. The set is split by first letter
into chunks of up to 63 KB gzipped, and `<Icon>` fetches the chunk it needs the first
time it is used. Until then it renders an empty `<svg>` of the right size, so the layout
does not move.

To have icons there on the first paint, or to render on a server, load them first:

```ts
import { loadIcons } from '@blue-orange-ai/foundations-icons';

await loadIcons(['home-line', 'settings-3-line']);
```

For an icon picker there are `iconNames`, the list of every name, and `loadAllIcons()`.

The UMD build cannot be split and contains the whole set (about 480 KB gzipped). Use the
ES module build where you can.

## Icon browser

```bash
cd packages/icons
npm start          # http://localhost:3000
```

A development page in the manner of remixicon.com. It is not part of the published package.

- Search by name or keyword: `trash` finds `delete-bin-line`. Press `/` to jump to the
  search field. Names copied from remixicon.com, with their `ri-` prefix, work as well.
- Narrow the list by category, or to line or fill icons only.
- Set a size and colour for the whole grid, and switch between light and dark.
- Click an icon to see it on its 24px grid and at common sizes, switch between its line and
  fill versions, copy its JSX, name or SVG, or save it as SVG or PNG.

The address keeps the search and the open icon, so it can be reloaded or shared. Icons
of our own are listed under "Our own"; run `npm run generate` after adding one and the
open page picks it up.

## Adding an icon

Open Claude Code in this repository and ask for it: "make a lighthouse icon, line and
fill". The [`create-icon`](.claude/skills/create-icon/SKILL.md) skill describes the
Remix style and comes with tools that draw, preview and check an icon.

By hand: save the SVG as `icons/custom/<Category>/<name>.svg`. It must be a single
`<path>` on a 24×24 `viewBox`, in this form:

```svg
<svg viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="…"/></svg>
```

The build validates custom icons and fails if a name is already taken. Leave
`icons/remix/` as it is: it is an exact copy of the upstream release.

## Development

```bash
cd packages/icons
npm start          # icon browser
npm run generate   # rebuild src/generated from the SVGs; start, build and test do this too
npm run build
npm test
```

## Licence

The Remix icons are under the Apache License 2.0. Read [NOTICE.md](NOTICE.md) before
adding icons from elsewhere: **Remix Icon 4.9 and later must not be copied into this
package**, because its new licence rules out use in another icon library.
