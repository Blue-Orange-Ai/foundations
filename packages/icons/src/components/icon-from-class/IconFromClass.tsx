import React from "react";

import {Icon, type IconProps} from "../icon/Icon";
import type {IconName} from "../../generated/iconNames";

export interface IconFromClassProps extends Omit<IconProps, "icon"> {
	/**
	 * An icon name or Remix Icon class: "home-line" and "ri-home-line" draw the same icon.
	 * Other classes may stand beside a `ri-` class and are kept. Nothing is drawn without a value.
	 */
	icon?: string | null;
}

/** The size helpers of the Remix stylesheet, such as ri-lg, which are not icons. */
const SIZE_HELPER = /^ri-(lg|xl|xxs|xs|sm|fw|\d+x)$/;

/**
 * `<Icon>` for a name that is only known at run time: a string prop, saved data, or anything
 * written for the Remix Icon font. Where the name is fixed use `<Icon>`, which checks it.
 *
 * The classes stay on the svg, so selectors such as `.ri-home-line` still find it. Several
 * classes without a `ri-` one belong to some other icon font and are rendered as an `<i>`.
 */
export const IconFromClass: React.FC<IconFromClassProps> = ({icon, className, ...props}) => {

	const classes = (icon ?? "").split(/\s+/).filter(Boolean);
	if (classes.length === 0) {
		return null;
	}

	const remixClass = classes.find((name) => name.startsWith("ri-") && !SIZE_HELPER.test(name));
	if (!remixClass && classes.length > 1) {
		return <i className={[...classes, className].filter(Boolean).join(" ")} style={props.style}></i>;
	}

	return (
		<Icon
			{...props}
			icon={(remixClass ? remixClass.slice("ri-".length) : classes[0]) as IconName}
			className={[...(remixClass ? classes : []), className].filter(Boolean).join(" ")}/>
	);
};
