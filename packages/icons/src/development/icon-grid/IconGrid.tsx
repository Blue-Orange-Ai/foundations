import React, {memo} from "react";

import './IconGrid.css'
import {Icon} from "../../components/icon/Icon";
import type {IconName} from "../../generated/iconNames";
import type {IconGroup} from "../utils/iconSearch";

interface TileProps {
	name: IconName;
	selected: boolean;
	onSelect: (name: IconName) => void;
}

const IconTile: React.FC<TileProps> = memo(({name, selected, onSelect}) => (
	<button
		type="button"
		className="icons-grid-tile"
		title={name}
		aria-pressed={selected}
		onClick={() => onSelect(name)}>
		<Icon icon={name}/>
		<span className="icons-grid-tile-name">{name}</span>
	</button>
));

interface Props {
	groups: IconGroup[];
	size: number;
	/** Empty for the text colour. */
	color: string;
	selected?: IconName;
	onSelect: (name: IconName) => void;
}

/**
 * The icons in titled sections. Size and colour reach the tiles through CSS, so
 * dragging the size slider does not re-render three thousand of them.
 */
export const IconGrid: React.FC<Props> = ({groups, size, color, selected, onSelect}) => (
	<div
		className="icons-grid"
		style={{"--icons-grid-size": `${size}px`, "--icons-grid-color": color || "currentColor"} as React.CSSProperties}>
		{groups.map(({title, icons}) => (
			<section key={title} className="icons-grid-section">
				<h2>{title} <span>{icons.length}</span></h2>
				<div className="icons-grid-tiles">
					{icons.map(({name}) => (
						<IconTile key={name} name={name} selected={name === selected} onSelect={onSelect}/>
					))}
				</div>
			</section>
		))}
	</div>
);
