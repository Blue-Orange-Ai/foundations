import React, {useEffect, useRef, useState} from "react";

import './IconSelector.css';
import {HelpIcon} from "../help/HelpIcon";
import {RequiredIcon} from "../required-icon/RequiredIcon";
import {Input} from "../input/Input";
import {Address} from "node:cluster";
import {Dropdown} from "../dropdown/basic/Dropdown";
import {DropdownItemObj} from "../../interfaces/AppInterfaces";
import {DropdownItemText} from "../dropdown/items/DropdownItemText/DropdownItemText";
import {ILogicalOperand} from "../../rules/rule-editor/RuleEditor";
import {DropdownItemIcon} from "../dropdown/items/DropdownItemIcon/DropdownItemIcon";

import {iconNames} from "@blue-orange-ai/foundations-icons";
import {EmojiSelection} from "../emoji/emoji-selection/EmojiSelection";
import {InputValidateCallback, useInputValidation} from "../validation/InputValidation";
import {InputValidationMessage} from "../validation/InputValidationMessage";

/** The value is markup because that is what saved selections hold. foundations-icons/dist/icons.css draws it. */
const ICON_OPTIONS = iconNames.map((name) => ({
	label: "ri-" + name,
	value: "<i class=\"ri-" + name + "\"></i>"
}));

interface Props {
	value?:string | null,
	label?:string,
	/** Registers the input with a surrounding FormGroup under this key. */
	name?: string,
	/** Overrides the message shown when a required field is left empty. */
	requiredMessage?: string,
	required?: boolean,
	help?: string,
	labelStyle?: React.CSSProperties,
	onChange?: (value: string) => void,
	validate?: InputValidateCallback<string>,
	validateOnChange?: boolean
}

export const IconSelector: React.FC<Props> = ({
										   value,
										   label,
										   name,
										   requiredMessage,
										   required=false,
										   help,
										   labelStyle={},
										   onChange,
										   validate,
										   validateOnChange=false

}) => {

	const [selectedIcon, setSelectedIcon] = useState(value === undefined || value === null ? "" : value);

	const {validationResult, isError, handleBlurValidation, handleChangeValidation} =
		useInputValidation<string>(validate, validateOnChange, {
			name: name,
			label: label,
			required: required,
			requiredMessage: requiredMessage,
			value: selectedIcon
		});

	const dispatchChange = (selectedIcon: string) => {
		setSelectedIcon(selectedIcon);
		if (onChange) {
			onChange(selectedIcon)
		}
		handleChangeValidation(selectedIcon);
	}

	const handleBlur = () => {
		handleBlurValidation(selectedIcon);
	}

	return (
		<div className="blue-orange-default-input-cont">
			{label &&
				<div
					className={"blue-orange-default-input-label-cont" + (isError ? " blue-orange-default-input-label-cont-error" : "")}
					style={labelStyle}>
					{label}
					{help && <HelpIcon label={help}></HelpIcon>}
					{required && <RequiredIcon></RequiredIcon>}
				</div>
			}
			<div
				className={"blue-orange-icon-selector" + (isError ? " blue-orange-icon-selector-invalid" : "")}
				onBlur={handleBlur}>
				<Dropdown filter={true} onSelection={(item: DropdownItemObj) => dispatchChange(item.reference)}>
					{ICON_OPTIONS.map((option) => (
						<DropdownItemIcon
							key={option.label}
							label={option.label}
							value={option.value}
							selected={value == option.value}
							src={option.label}></DropdownItemIcon>
					))}
				</Dropdown>
			</div>
			<InputValidationMessage result={validationResult}></InputValidationMessage>
		</div>

	);
};