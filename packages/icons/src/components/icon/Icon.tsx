import React, {useEffect, useReducer} from "react";

import './Icon.css'
import type {IconName} from "../../generated/iconNames";
import {getIconPath, loadIcons} from "../../utils/iconLoader";

export interface IconProps extends Omit<React.ComponentPropsWithoutRef<"svg">, "children" | "width" | "height" | "color"> {
	/** The icon to draw, e.g. "home-line". */
	icon: IconName;
	/** Any CSS length. Follows `height` when only that is given, otherwise the surrounding font size. */
	width?: string | number;
	/** Any CSS length. Follows `width` when only that is given, otherwise the surrounding font size. */
	height?: string | number;
	/** A hex colour, or any other CSS colour. Defaults to the surrounding text colour. */
	color?: string;
	/** Names the icon for assistive technology. Without it the icon is treated as decoration. */
	title?: string;
}

/**
 * Draws an icon by name. The path data is fetched the first time an icon is used;
 * until it arrives an empty svg of the final size holds the space, so nothing moves.
 */
export const Icon: React.FC<IconProps> = ({
											  icon,
											  width,
											  height,
											  color = "currentColor",
											  title,
											  className,
											  ...svgProps}) => {

	const [, rerender] = useReducer((count: number) => count + 1, 0);

	const path = getIconPath(icon);

	useEffect(() => {
		if (path !== undefined) {
			return;
		}
		let mounted = true;
		loadIcons([icon]).then(
			() => mounted && rerender(),
			(error) => console.error(`[foundations-icons] Unable to load icon "${icon}".`, error)
		);
		return () => {
			mounted = false;
		};
	}, [icon, path]);

	const named = Boolean(title || svgProps["aria-label"] || svgProps["aria-labelledby"]);

	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 24 24"
			role={named ? "img" : undefined}
			aria-hidden={named ? undefined : true}
			data-icon={icon}
			{...svgProps}
			className={className ? `blue-orange-icon ${className}` : "blue-orange-icon"}
			width={width ?? height ?? "1em"}
			height={height ?? width ?? "1em"}
			fill={color}>
			{title && <title>{title}</title>}
			{path && <path d={path}/>}
		</svg>
	);
};
