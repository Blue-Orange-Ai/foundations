import React from "react";
import {Icon} from "@blue-orange-ai/foundations-icons";

import './RequiredIcon.css'

interface Props {
	style?: React.CSSProperties
}

export const RequiredIcon: React.FC<Props> = ({style={}}) => {


	return (
		<div className="blue-orange-default-required-icon" style={style}>
			<Icon icon="asterisk"></Icon>
		</div>
	)
}