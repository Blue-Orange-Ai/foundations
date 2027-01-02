import React, {useDeferredValue, useEffect, useMemo, useState} from "react";

import './Workspace.css'
import {Icon} from "../../components/icon/Icon";
import {type IconName, iconNames} from "../../generated/iconNames";

const PAGE_SIZE = 300;

/**
 * Development harness for the icons package: a searchable gallery of every icon,
 * with the props of <Icon> on controls. Clicking an icon copies its JSX.
 */
export const Workspace: React.FC = () => {

	const [query, setQuery] = useState<string>("");

	const [size, setSize] = useState<number>(24);

	const [color, setColor] = useState<string>("");

	const [dark, setDark] = useState<boolean>(false);

	const [limit, setLimit] = useState<number>(PAGE_SIZE);

	const [copied, setCopied] = useState<IconName>();

	const deferredQuery = useDeferredValue(query);

	const matches = useMemo(() => {
		const words = deferredQuery.toLowerCase().split(/[\s-]+/).filter(Boolean);
		return iconNames.filter((name) => words.every((word) => name.includes(word)));
	}, [deferredQuery]);

	useEffect(() => setLimit(PAGE_SIZE), [deferredQuery]);

	useEffect(() => {
		document.body.classList.toggle("dark", dark);
	}, [dark]);

	const copy = async (name: IconName) => {
		await navigator.clipboard.writeText(`<Icon icon="${name}" />`);
		setCopied(name);
	};

	return (
		<main className="icons-workspace">
			<header className="icons-workspace-controls">
				<input
					type="search"
					aria-label="Search icons"
					placeholder={`Search ${iconNames.length} icons`}
					value={query}
					onChange={(event) => setQuery(event.target.value)}/>
				<label>
					Size
					<input type="range" min={12} max={96} value={size} onChange={(event) => setSize(Number(event.target.value))}/>
					{size}px
				</label>
				<label>
					Colour
					<input type="text" placeholder="currentColor" value={color} onChange={(event) => setColor(event.target.value)}/>
				</label>
				<label>
					<input type="checkbox" checked={dark} onChange={(event) => setDark(event.target.checked)}/>
					Dark
				</label>
				<span role="status">{copied ? `Copied ${copied}` : `${matches.length} icons`}</span>
			</header>
			<p>
				In a line of text <Icon icon="home-line"/> an icon takes the size and colour of the words
				around it <Icon icon="arrow-right-line"/> unless told otherwise <Icon icon="heart-fill" width="1.5em" color="#ff6600"/>
			</p>
			<div className="icons-workspace-grid">
				{matches.slice(0, limit).map((name) => (
					<button key={name} type="button" onClick={() => copy(name)}>
						<Icon icon={name} width={`${size}px`} color={color || undefined}/>
						{name}
					</button>
				))}
			</div>
			{matches.length > limit &&
				<button type="button" onClick={() => setLimit(limit + PAGE_SIZE)}>Show more</button>}
		</main>
	);
};
