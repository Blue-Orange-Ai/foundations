import React, {useCallback, useDeferredValue, useEffect, useMemo, useRef, useState} from "react";

import './Workspace.css'
import {Icon} from "../../components/icon/Icon";
import {iconCatalog} from "../../generated/iconCatalog";
import type {IconName} from "../../generated/iconNames";
import {IconDetail} from "../icon-detail/IconDetail";
import {IconGrid} from "../icon-grid/IconGrid";
import {CUSTOM, groupIcons, type IconStyle} from "../utils/iconSearch";

const STYLES: Array<{value: IconStyle; label: string}> = [
	{value: "all", label: "All"},
	{value: "line", label: "Line"},
	{value: "fill", label: "Fill"}
];

const CATEGORIES = [...new Set(iconCatalog.map(({category}) => category))].sort();

const HAS_CUSTOM = iconCatalog.some(({custom}) => custom);

const ALL = "all";

const DEFAULT_SIZE = 24;

const isHexColor = (color: string): boolean => /^#([\da-f]{3}|[\da-f]{6})$/i.test(color);

/** The view is kept in the address, so a reload or a shared link comes back to the same icon. */
const readAddress = () => {
	const params = new URLSearchParams(window.location.search);
	const category = params.get("category") ?? undefined;
	const style = params.get("style");
	return {
		query: params.get("q") ?? "",
		category: category === CUSTOM || CATEGORIES.includes(category ?? "") ? category : undefined,
		style: STYLES.find(({value}) => value === style)?.value ?? "all",
		selected: iconCatalog.find(({name}) => name === params.get("icon"))?.name
	};
};

/**
 * Development page for the icons package: browse the whole set by category, search it
 * by name or keyword, and see any icon at the size and in the colour it will be used.
 */
export const Workspace: React.FC = () => {

	const [initial] = useState(readAddress);

	const [query, setQuery] = useState<string>(initial.query);

	const [category, setCategory] = useState<string | undefined>(initial.category);

	const [style, setStyle] = useState<IconStyle>(initial.style);

	const [selected, setSelected] = useState<IconName | undefined>(initial.selected);

	const [size, setSize] = useState<number>(DEFAULT_SIZE);

	const [colorText, setColorText] = useState<string>("");

	const [dark, setDark] = useState<boolean>(() => window.matchMedia("(prefers-color-scheme: dark)").matches);

	const searchRef = useRef<HTMLInputElement>(null);

	const color = isHexColor(colorText) ? colorText : "";

	const deferredQuery = useDeferredValue(query);

	const groups = useMemo(
		() => groupIcons(iconCatalog, {query: deferredQuery, category, style}),
		[deferredQuery, category, style]
	);

	const counts = useMemo(() => {
		const byCategory = new Map<string, number>();
		const matches = groupIcons(iconCatalog, {query: deferredQuery, style}).flatMap(({icons}) => icons);
		byCategory.set(ALL, matches.length);
		matches.forEach((icon) => {
			byCategory.set(icon.category, (byCategory.get(icon.category) ?? 0) + 1);
			if (icon.custom) {
				byCategory.set(CUSTOM, (byCategory.get(CUSTOM) ?? 0) + 1);
			}
		});
		return byCategory;
	}, [deferredQuery, style]);

	const total = groups.reduce((sum, {icons}) => sum + icons.length, 0);

	const selectedIcon = iconCatalog.find(({name}) => name === selected);

	useEffect(() => {
		const params = new URLSearchParams();
		if (query) params.set("q", query);
		if (category) params.set("category", category);
		if (style !== "all") params.set("style", style);
		if (selected) params.set("icon", selected);
		const search = params.toString();
		window.history.replaceState(null, "", search ? `?${search}` : window.location.pathname);
	}, [query, category, style, selected]);

	// A new set of results starts at its first icon.
	useEffect(() => {
		window.scrollTo(0, 0);
	}, [deferredQuery, category, style]);

	useEffect(() => {
		document.body.classList.toggle("dark", dark);
	}, [dark]);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const typing = event.target instanceof HTMLInputElement;
			if (event.key === "/" && !typing) {
				event.preventDefault();
				searchRef.current?.focus();
			} else if (event.key === "Escape" && !typing) {
				setSelected(undefined);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	const searchEverywhere = useCallback((word: string) => {
		setCategory(undefined);
		setQuery(word);
	}, []);

	const categoryButton = (value: string | undefined, label: string, count: number) => (
		<button key={label} type="button" data-empty={count === 0} aria-pressed={category === value} onClick={() => setCategory(value)}>
			{label}<span>{count}</span>
		</button>
	);

	return (
		<div className="icons-workspace">
			<header className="icons-workspace-header">
				<h1>Icons</h1>
				<div className="icons-workspace-search">
					<Icon icon="search-line" width="20px"/>
					<input
						ref={searchRef}
						type="search"
						autoFocus
						aria-label="Search icons"
						placeholder="Search by name or keyword, like trash or money"
						value={query}
						onChange={(event) => setQuery(event.target.value)}/>
				</div>
				<div className="icons-segments" role="group" aria-label="Style">
					{STYLES.map(({value, label}) => (
						<button key={value} type="button" aria-pressed={style === value} onClick={() => setStyle(value)}>{label}</button>
					))}
				</div>
				<label className="icons-workspace-size">
					<span>Size</span>
					<input type="range" min={12} max={96} value={size} onChange={(event) => setSize(Number(event.target.value))}/>
					<output>{size}px</output>
				</label>
				<div className="icons-workspace-color">
					<input
						type="color"
						aria-label="Pick a colour"
						value={color.length === 7 ? color : dark ? "#ffffff" : "#0a0a0a"}
						onChange={(event) => setColorText(event.target.value)}/>
					<input
						type="text"
						aria-label="Hex colour"
						placeholder="Text colour"
						spellCheck={false}
						aria-invalid={colorText !== "" && !color}
						value={colorText}
						onChange={(event) => setColorText(event.target.value.trim())}/>
				</div>
				<button
					type="button"
					className="icons-button icons-button-quiet"
					aria-label={dark ? "Use the light theme" : "Use the dark theme"}
					onClick={() => setDark(!dark)}>
					<Icon icon={dark ? "sun-line" : "moon-line"} width="20px"/>
				</button>
			</header>

			<div className={selectedIcon ? "icons-workspace-body icons-workspace-body-detailed" : "icons-workspace-body"}>
				<nav className="icons-workspace-categories" aria-label="Categories">
					{categoryButton(undefined, "All icons", counts.get(ALL)!)}
					{HAS_CUSTOM && categoryButton(CUSTOM, "Our own", counts.get(CUSTOM) ?? 0)}
					{CATEGORIES.map((name) => categoryButton(name, name, counts.get(name) ?? 0))}
				</nav>

				<main>
					<p className="icons-workspace-count" role="status">
						{total === 1 ? "1 icon" : `${total.toLocaleString()} icons`}
						{deferredQuery.trim() && ` for “${deferredQuery.trim()}”`}
					</p>
					{total > 0
						? <IconGrid groups={groups} size={size} color={color} selected={selected} onSelect={setSelected}/>
						: <div className="icons-workspace-empty">
							<p>Try another word for it, or ask Claude Code to draw it with the create-icon skill.</p>
							{(category || style !== "all") &&
								<button type="button" className="icons-button" onClick={() => {
									setCategory(undefined);
									setStyle("all");
								}}>Search all categories and styles</button>}
						</div>}
				</main>

				{selectedIcon &&
					<IconDetail
						icon={selectedIcon}
						appearance={{size, color}}
						onSelect={setSelected}
						onSearch={searchEverywhere}
						onClose={() => setSelected(undefined)}/>}
			</div>
		</div>
	);
};
