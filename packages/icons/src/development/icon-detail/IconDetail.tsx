import React, {useEffect, useState} from "react";

import './IconDetail.css'
import {Icon} from "../../components/icon/Icon";
import {type CatalogIcon, iconCatalog} from "../../generated/iconCatalog";
import type {IconName} from "../../generated/iconNames";
import {downloadPng, downloadSvg, type IconAppearance, toJsx, toSvg} from "../utils/iconExport";
import {baseName} from "../utils/iconSearch";

const SAMPLE_SIZES = [16, 20, 24, 32, 48];

const GRID_LINES = Array.from({length: 25}, (_, line) => `M${line} 0V24M0 ${line}H24`).join("");

interface Props {
	icon: CatalogIcon;
	appearance: IconAppearance;
	onSelect: (name: IconName) => void;
	onSearch: (query: string) => void;
	onClose: () => void;
}

/** Everything about one icon: how it renders, its other style, and ways to take it away. */
export const IconDetail: React.FC<Props> = ({icon, appearance, onSelect, onSearch, onClose}) => {

	const {name, category, custom, keywords} = icon;

	const [message, setMessage] = useState<string>("");

	const styles = iconCatalog.filter((other) => baseName(other.name) === baseName(name));

	// Upstream's keywords are in English and Chinese. Both can be searched; only the English is shown.
	const shownKeywords = [...new Set(keywords.split(",").map((word) => word.trim()))].filter((word) => /^[\w -]+$/.test(word));

	const jsx = toJsx(name, appearance);

	useEffect(() => setMessage(""), [name, appearance.size, appearance.color]);

	const run = async (action: () => Promise<void>, done: string) => {
		try {
			await action();
			setMessage(done);
		} catch (error) {
			console.error(error);
			setMessage("That did not work. The console says why.");
		}
	};

	const copy = async (text: string | Promise<string>) => navigator.clipboard.writeText(await text);

	return (
		<aside className="icons-detail" aria-label={`Details of ${name}`}>
			<header>
				<h2>{name}</h2>
				<button type="button" className="icons-button icons-button-quiet" aria-label="Close details" onClick={onClose}>
					<Icon icon="close-line" width="20px"/>
				</button>
			</header>

			<div className="icons-detail-canvas">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d={GRID_LINES}/></svg>
				<Icon icon={name} width="100%" color={appearance.color || undefined} title={name}/>
			</div>

			<div className="icons-detail-samples">
				{SAMPLE_SIZES.map((size) => (
					<figure key={size}>
						<Icon icon={name} width={`${size}px`} color={appearance.color || undefined}/>
						<figcaption>{size}</figcaption>
					</figure>
				))}
			</div>

			{styles.length > 1 &&
				<div className="icons-segments" role="group" aria-label="Style of this icon">
					{styles.map((style) => (
						<button key={style.name} type="button" aria-pressed={style.name === name} onClick={() => onSelect(style.name)}>
							<Icon icon={style.name} width="18px"/>
							{style.name.endsWith("-fill") ? "Fill" : style.name.endsWith("-line") ? "Line" : "Single"}
						</button>
					))}
				</div>}

			<code className="icons-detail-code">{jsx}</code>

			<div className="icons-detail-actions">
				<button type="button" className="icons-button icons-button-primary" onClick={() => run(() => copy(jsx), "Copied the JSX.")}>
					<Icon icon="code-line" width="18px"/>Copy JSX
				</button>
				<button type="button" className="icons-button" onClick={() => run(() => copy(name), "Copied the name.")}>Copy name</button>
				<button type="button" className="icons-button" onClick={() => run(() => copy(toSvg(name, appearance)), "Copied the SVG.")}>Copy SVG</button>
				<button type="button" className="icons-button" onClick={() => run(() => downloadSvg(name, appearance), "Saved the SVG.")}>Save SVG</button>
				<button type="button" className="icons-button" onClick={() => run(() => downloadPng(name, appearance), `Saved a ${appearance.size}px PNG.`)}>Save PNG</button>
			</div>
			<p className="icons-detail-message" role="status">{message}</p>

			<p className="icons-detail-origin">{category}, {custom ? "one of our own icons" : "from Remix Icon 4.8.0"}</p>
			{shownKeywords.length > 0 &&
				<div className="icons-detail-keywords" role="group" aria-label="Search by keyword">
					{shownKeywords.map((word) => (
						<button key={word} type="button" onClick={() => onSearch(word)}>{word}</button>
					))}
				</div>}
		</aside>
	);
};
