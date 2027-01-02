import React, {ReactNode, useState} from "react";
import {IconFromClass} from "@blue-orange-ai/foundations-icons";

import './DropdownItemIcon.css'

interface Props {
	src: string,
	label: string,
	value: string,
	selected: boolean,
	disabled?: boolean
}
export const DropdownItemIcon: React.FC<Props> = ({src, label, value, selected, disabled=false}) => {

	const textStyle: React.CSSProperties = {
		fontWeight: 500
	}

	return (
		<div className="blue-orange-dropdown-item-icon no-select">
			<div className="blue-orange-dropdown-item-icon-src">
				<IconFromClass icon={src}></IconFromClass>
			</div>
			<div className="blue-orange-dropdown-item-icon-text" style={textStyle}>{label}</div>
		</div>
	)
}