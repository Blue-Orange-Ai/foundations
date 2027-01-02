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
not in this package. `npm start` opens a searchable gallery of the ones that are.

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
npm start          # gallery
npm run generate   # rebuild src/generated from the SVGs; start, build and test do this too
npm run build
npm test
```

## Licence

The Remix icons are under the Apache License 2.0. Read [NOTICE.md](NOTICE.md) before
adding icons from elsewhere: **Remix Icon 4.9 and later must not be copied into this
package**, because its new licence rules out use in another icon library.
