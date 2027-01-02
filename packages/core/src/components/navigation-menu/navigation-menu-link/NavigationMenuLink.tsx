import React from "react";
import {IconFromClass} from "@blue-orange-ai/foundations-icons";

import './NavigationMenuLink.css'
import {sanitizeUrl} from "../../utils/SanitizeUrl";

interface Props {
	/** The bold first line. */
	label?: string;
	/** The muted second line. */
	description?: string;
	/** An icon name shown before the text. */
	icon?: string;
	href?: string;
	active?: boolean;
	onClick?: () => void;
	/** Replaces the label / description pair entirely. */
	children?: React.ReactNode;
	style?: React.CSSProperties;
}

/**
 * A row inside a NavigationMenu panel.
 */
export const NavigationMenuLink: React.FC<Props> = ({
														label,
														description,
														icon,
														href,
														active = false,
														onClick,
														children,
														style = {}}) => {

	const className = active
		? "blue-orange-navigation-menu-link blue-orange-navigation-menu-link-active"
		: "blue-orange-navigation-menu-link";

	const content = (
		<>
			{icon && <IconFromClass icon={icon} className="blue-orange-navigation-menu-link-icon"></IconFromClass>}
			<div className="blue-orange-navigation-menu-link-text">
				{children ?? (
					<>
						{label && <div className="blue-orange-navigation-menu-link-label">{label}</div>}
						{description && <div className="blue-orange-navigation-menu-link-description">{description}</div>}
					</>
				)}
			</div>
		</>
	);

	// Menus are often built from data, so a `javascript:` href falls back to
	// the plain row rather than becoming a link.
	const safeHref = sanitizeUrl(href);

	if (safeHref) {
		return (
			<a className={className} href={safeHref} onClick={onClick} style={style}>
				{content}
			</a>
		)
	}

	return (
		<div
			className={className}
			role="link"
			tabIndex={0}
			onClick={onClick}
			onKeyDown={(event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					if (onClick) {
						onClick();
					}
				}
			}}
			style={style}>
			{content}
		</div>
	)
}
