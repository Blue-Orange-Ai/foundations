import React, {useRef, useState} from "react";
import {Icon} from "@blue-orange-ai/foundations-icons";

import './AvatarEmpty.css';

interface Props {
	height: number
}

export const AvatarEmpty: React.FC<Props> = ({height}) => {

	const fontSizeStyle: React.CSSProperties = {
		fontSize: height * 0.6 + "px"
	}

	return (
		<div className="blue-orange-default-avatar-empty">
			<Icon icon="user-4-line" style={fontSizeStyle}></Icon>
		</div>
	);
};