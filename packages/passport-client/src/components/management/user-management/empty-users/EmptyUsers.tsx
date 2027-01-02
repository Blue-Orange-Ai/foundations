import React from "react";
import {Icon} from "@blue-orange-ai/foundations-icons";
import {IUser} from "../../../../interfaces/AppInterfaces";

import './EmptyUsers.css'

interface Props {
	user?: IUser
}
export const EmptyUsers: React.FC<Props> = ({}) => {



	return (
		<div className="passport-user-management-empty-users">
			<div className="passport-user-management-empty-users-avatar">
				<div className="passport-user-management-empty-users-avatar-icon">
					<Icon icon="user-4-line"></Icon>
				</div>
			</div>
			<div className="passport-user-management-empty-users-message">No users found</div>
		</div>
	)
}