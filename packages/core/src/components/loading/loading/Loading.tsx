import React from "react";
import {Icon} from "@blue-orange-ai/foundations-icons";

import './Loading.css'

interface Props {
	fontSize: string;
	color: string;
}

export const Loading: React.FC<Props> = ({fontSize, color}) => {

	const style: React.CSSProperties = {
		fontSize: fontSize,
		color: color
	}

	return (
		<div style={style}>
			<Icon icon="loader-4-line" className="rotate-spinner"></Icon>
		</div>
	)
}