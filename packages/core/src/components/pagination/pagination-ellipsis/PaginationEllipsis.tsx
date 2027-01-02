import React from "react";
import {Icon} from "@blue-orange-ai/foundations-icons";

import './PaginationEllipsis.css'

interface Props {
	style?: React.CSSProperties;
}

/**
 * Marks the pages skipped over between two page links.
 */
export const PaginationEllipsis: React.FC<Props> = ({style={}}) => {

	return (
		<div className="blue-orange-pagination-ellipsis no-select" aria-hidden={true} style={style}>
			<Icon icon="more-line"></Icon>
		</div>
	)
}
