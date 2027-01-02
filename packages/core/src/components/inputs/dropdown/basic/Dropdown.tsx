import React, {useEffect, useLayoutEffect, useRef, useState} from "react";
import {Icon} from "@blue-orange-ai/foundations-icons";
import {createPortal} from "react-dom";
import './Dropdown.css'
import {DropdownItemObj, DropdownItemType} from "../../../interfaces/AppInterfaces";
import {DropdownItem} from "../items/DropdownItem/DropdownItem";
import {Input} from "../../input/Input";
import Fuse from "fuse.js";
import {Checkbox} from "../../checkbox/Checkbox";
import {DropdownItemStyle} from "../items/DropdownItemStyle/DropdownItemStyle";
import {HelpIcon} from "../../help/HelpIcon";
import {RequiredIcon} from "../../required-icon/RequiredIcon";
import {DropdownItemHeading} from "../items/DropdownItemHeading/DropdownItemHeading";
import {DropdownItemIcon} from "../items/DropdownItemIcon/DropdownItemIcon";
import {DropdownItemImage} from "../items/DropdownItemImage/DropdownItemImage";
import {DropdownItemText} from "../items/DropdownItemText/DropdownItemText";
import {InputValidateCallback, useInputValidation} from "../../validation/InputValidation";
import {InputValidationMessage} from "../../validation/InputValidationMessage";
import {useOverlayTheme} from "../../../layouts/utils/useOverlayTheme";

interface Props {
	children: React.ReactNode,
	placeholder?: string,
	disabled?: boolean,
	contextWidth?: number | string,
	contextMaxHeight?: number,
	/** Extra class on the popup. The popup is portalled to the body, so a caller cannot reach
	 * it with a descendant selector off its own wrapper. */
	contextClassName?: string,
	closeOnClick?: boolean,
	allowMultipleSelection?: boolean,
	onSelection?: (item: DropdownItemObj) => void,
	onItemsSelected?: (items: Array<DropdownItemObj>) => void,
	onUpdate?: (items: Array<DropdownItemObj>) => void,
	/** Called whenever the popup opens or closes. */
	onVisibilityChange?: (visible: boolean) => void,
	filter?: boolean,
	label?:string,
	/** Registers the input with a surrounding FormGroup under this key. */
	name?: string,
	/** Overrides the message shown when a required field is left empty. */
	requiredMessage?: string,
	required?: boolean,
	help?: string,
	style?: React.CSSProperties,
	labelStyle?: React.CSSProperties,
	validate?: InputValidateCallback<DropdownItemObj>,
	validateOnChange?: boolean
}

export const Dropdown: React.FC<Props> = ({
												   children,
												   disabled,
												   placeholder="No items selected...",
												   contextWidth,
												   contextMaxHeight,
												   contextClassName,
												   closeOnClick = true,
													allowMultipleSelection = false,
													onSelection,
													onItemsSelected,
													onUpdate,
													onVisibilityChange,
													filter=false,
												    label,
												    name,
												    requiredMessage,
												    required=false,
												    help,
												    style = {},
												    labelStyle={},
												    validate,
												    validateOnChange=false
											   }) => {

	const items:Array<DropdownItemObj> = []

	// Walks fragments rather than only the top level: React.Children does not descend into one, so
	// items wrapped in a <> — a helper that returns a group of them, a conditional block — would
	// match no branch below and leave the popup empty.
	const collectItems = (nodes: React.ReactNode) => {
		React.Children.forEach(nodes, child => {
			if (React.isValidElement(child)) {
				if (child.type === React.Fragment) {
					collectItems((child.props as {children?: React.ReactNode}).children)
				} else if (child.type === DropdownItemHeading) {
					items.push({
						label: (child.props as any).label,
						reference: (child.props as any).value,
						selected: (child.props as any).selected,
						type: DropdownItemType.HEADING,
						disabled: (child.props as any).disabled,
						heading: true
					})
				} else if (child.type === DropdownItemIcon) {
					items.push({
						label: (child.props as any).label,
						reference: (child.props as any).value,
						selected: (child.props as any).selected,
						type: DropdownItemType.ICON,
						disabled: (child.props as any).disabled,
						icon: true,
						src: (child.props as any).src
					})
				} else if (child.type === DropdownItemImage) {
					items.push({
						label: (child.props as any).label,
						reference: (child.props as any).value,
						selected: (child.props as any).selected,
						type: DropdownItemType.IMAGE,
						disabled: (child.props as any).disabled,
						image: true,
						src: (child.props as any).src
					})
				} else if (child.type === DropdownItemText) {
					items.push({
						label: (child.props as any).label,
						reference: (child.props as any).value,
						selected: (child.props as any).selected,
						type: DropdownItemType.TEXT,
						disabled: (child.props as any).disabled,
					})
				}
			}
		});
	}

	collectItems(children);

	const [visible, setVisible] = useState(false);

	const [blockMouseClick, setBlockMouseClick] = useState(false);

	const [lastUpdated, setLastUpdated] = useState(new Date());

	const inputRef = useRef<HTMLDivElement | null>(null);

	const dropdownRef = useRef<HTMLDivElement | null>(null);

	const visibleRef = useRef(visible);

	const blockMouseClickRef = useRef(blockMouseClick);

	const dropdownOpenedRef = useRef(false);

	const {anchorRef, themeClass} = useOverlayTheme(visible);

	useEffect(() => {
		visibleRef.current = visible;
	}, [visible]);

	useEffect(() => {
		if (visible) {
			dropdownOpenedRef.current = true;
		} else if (dropdownOpenedRef.current) {
			handleBlurValidation(selectedValue);
		}
	}, [visible]);

	useEffect(() => {
		if (onVisibilityChange) {
			onVisibilityChange(visible);
		}
	}, [visible]);

	useEffect(() => {
		blockMouseClickRef.current = blockMouseClick;
	}, [blockMouseClick]);

	const fuseOptions = {
		keys: [
			"label",
		],
		threshold: 0.2, // Lower threshold for stricter matches
		caseSensitive: false, // Case-insensitive matches
		distance: 100, // Short distance for stricter matches
		minMatchCharLength: 1, // Minimum 3 characters must match
	};

	const getInitialSelectedValue = () => {
		var selectedVal = undefined
		items.forEach(item => {
			if (item.selected) {
				selectedVal = item
			}
		})
		if (selectedVal !== undefined) {
			return selectedVal;
		}
		return {
			label: "Select a Value....",
			reference: "-1",
			selected: false,
			type: DropdownItemType.TEXT
		}
	}

	const [selectedValue, setSelectedValue] = useState<DropdownItemObj>(getInitialSelectedValue())

	const {validationResult, isError, handleBlurValidation, handleChangeValidation} =
		useInputValidation<DropdownItemObj>(validate, validateOnChange, {
			name: name,
			label: label,
			required: required,
			requiredMessage: requiredMessage,
			// The placeholder is a real item, so it has to be normalised away for
			// the required check to see an untouched dropdown as empty.
			getValue: () => selectedValue?.reference === "-1" ? undefined as any : selectedValue
		});

	const [selectedItems, setSelectedItems] = useState<Array<DropdownItemObj>>(items.filter(item => item.selected))

	const [modifiedItems, setModifiedItems] = useState<Array<DropdownItemObj>>(items)

	const [queryItems, setQueryItems] = useState<Array<DropdownItemObj>>(items)

	const queryItemsRef = useRef<Array<DropdownItemObj>>(items);

	useEffect(() => {
		if (onSelection) {
			onSelection(selectedValue);
		}
	}, [selectedValue]);

	useEffect(() => {
		if (onItemsSelected) {
			onItemsSelected(selectedItems);
		}
	}, [selectedItems]);

	useEffect(() => {
		if (onUpdate) {
			onUpdate(modifiedItems);
		}
	}, [modifiedItems]);

	const isDescendantOf = (parent:HTMLElement | null, child:HTMLElement | null) =>{
		if (parent && child) {
			if (parent === child) {
				return child
			}
			try{
				var node = child.parentElement;
				while (node != null){
					if (node === parent){
						return node;
					}
					node = node.parentElement;
				}
				return null;
			} catch (e) {
				return null;
			}
		}
		return null;
	}

	const isDescendantOfClassName = (className:string, child:HTMLElement) =>{
		try{
			if (child.classList.contains(className)) {
				return true
			}
			var node = child.parentElement;
			while (node != null){
				if (node.classList.contains(className)){
					return true;
				}
				node = node.parentElement;
			}
			return false;
		} catch (e) {
			return false;
		}
	}


	// The popup is `position: fixed` and portalled to the body, so it is placed from the anchor's
	// viewport rect. That rect is re-measured while the popup is open — a scroll or resize anywhere
	// on the page moves the input out from under a popup that was placed once and left alone.
	const [anchorRect, setAnchorRect] = useState<DOMRect | undefined>(undefined);

	useLayoutEffect(() => {
		if (!visible) {
			setAnchorRect(undefined);
			return;
		}
		const measure = () => {
			const rect = inputRef.current?.getBoundingClientRect();
			if (rect) {
				setAnchorRect(rect);
			}
		};
		measure();
		// capture phase so a scroll inside any panel between the input and the page is caught, not
		// just one on the window itself
		window.addEventListener('scroll', measure, true);
		window.addEventListener('resize', measure);
		return () => {
			window.removeEventListener('scroll', measure, true);
			window.removeEventListener('resize', measure);
		}
	}, [visible]);

	/**
	 * A percentage contextWidth is measured against the input rather than left to CSS: the popup is
	 * fixed, so the browser would resolve `100%` against the viewport and render it a screen wide.
	 */
	const resolveContextWidth = (): number | string => {
		if (contextWidth == undefined) {
			return anchorRect == undefined ? "fit-content" : anchorRect.width + "px";
		}
		if (typeof contextWidth != "string") {
			return contextWidth;
		}
		const percentage = /^\s*(\d+(?:\.\d+)?)%\s*$/.exec(contextWidth);
		if (percentage && anchorRect != undefined) {
			return anchorRect.width * (Number(percentage[1]) / 100) + "px";
		}
		return contextWidth;
	}

	const calculateLeftPosition = (width: number | string) => {
		if (anchorRect == undefined) {
			return 0;
		}
		// a popup sized off its content has no width to centre with, so it just starts at the input
		const resolved = typeof width == "number" ? width : parseFloat(width);
		if (isNaN(resolved)) {
			return Math.max(0, anchorRect.left);
		}
		const offset = (resolved - anchorRect.width) / 2;
		return Math.max(0, anchorRect.left - offset);
	}

	const isPosAbove = () => {
		return anchorRect != undefined && anchorRect.top > window.innerHeight / 2;
	}

	const resolvedContextWidth = resolveContextWidth();

	// A popup wider than its input (e.g. contextWidth="max-content") can run off the right of the
	// viewport, so it is pulled back on once its rendered width is known. The width is what is
	// tracked rather than the clamped left itself — clamping off the popup's own measured position
	// would feed the correction back into the next measurement and never settle.
	const [popupWidth, setPopupWidth] = useState<number | undefined>(undefined);

	useLayoutEffect(() => {
		if (!visible) {
			setPopupWidth(undefined);
			return;
		}
		const rect = dropdownRef.current?.getBoundingClientRect();
		if (rect) {
			setPopupWidth(rect.width);
		}
	}, [visible, queryItems.length, anchorRect, resolvedContextWidth]);

	const calculateClampedLeft = () => {
		const left = calculateLeftPosition(resolvedContextWidth);
		if (popupWidth == undefined) {
			return left;
		}
		return Math.max(10, Math.min(left, window.innerWidth - 10 - popupWidth));
	}

	var dropdownWindowStyle: React.CSSProperties = {
		display: "flex",
		flexDirection: "column",
		width: resolvedContextWidth,
		maxHeight: contextMaxHeight == undefined ? "200px" : contextMaxHeight,
		left: calculateClampedLeft(),
		bottom: isPosAbove() && anchorRect != undefined ? (window.innerHeight - anchorRect.bottom) + anchorRect.height + 10 + "px" : "unset",
		top: !isPosAbove() && anchorRect != undefined ? anchorRect.top + anchorRect.height + 10 + "px" : "unset",
	}

	var dropdownItemStyle: React.CSSProperties = {
		marginTop: filter ? "54px" : "unset",
		width: "100%",
		height: "100%",
		overflow: "auto"
	}

	const handleClick = (e:MouseEvent) => {
		const target = e.target as HTMLElement;
		if (dropdownRef && isDescendantOf(dropdownRef.current, target)) {
		} else if (visibleRef.current && !blockMouseClickRef.current) {
			setVisible(false);
		}
	};

	const getFocusedItemIdx = () => {
		for (var i=0; i < queryItemsRef.current.length; i++) {
			if (queryItemsRef.current[i].focused) {
				return i;
			}
		}
		return -1;
	}

	const getNextSelectableItem = () => {
		var focusedItem = getFocusedItemIdx();
		for (var i= focusedItem + 1; i < queryItemsRef.current.length; i++) {
			if (queryItemsRef.current[i].type != DropdownItemType.HEADING && !queryItemsRef.current[i].disabled) {
				return i;
			}
		}
		return -1;
	}

	const getPreviousSelectableItem = () => {
		var focusedItem = getFocusedItemIdx() == -1 ? queryItems.length : getFocusedItemIdx();
		for (var i= focusedItem -1; i >= 0; i--) {
			if (queryItems[i].type != DropdownItemType.HEADING && !queryItems[i].disabled) {
				return i;
			}
		}
		return queryItems.length;
	}

	const handleKeyDownEvent = (e:KeyboardEvent) => {
		try{
			var modQueryItems = queryItemsRef.current;
			if (e.key == "ArrowDown" && visibleRef.current) {
				e.preventDefault();
				var nextFocusedItem = getNextSelectableItem();
				modQueryItems.forEach(item => item.focused = false);
				if (nextFocusedItem > -1) {
					modQueryItems[nextFocusedItem].focused = true;
				}
				setQueryItems(modQueryItems);
				queryItemsRef.current = modQueryItems;
				setLastUpdated(new Date())
			} else if (e.key == "ArrowUp" && visibleRef.current) {
				e.preventDefault();
				var prevFocusedItem = getPreviousSelectableItem();
				modQueryItems.forEach(item => item.focused = false);
				if (prevFocusedItem < queryItems.length) {
					modQueryItems[prevFocusedItem].focused = true;
				}
				setQueryItems(modQueryItems);
				queryItemsRef.current = modQueryItems;
				setLastUpdated(new Date())
			} else if (e.key == "Enter" && visibleRef.current) {
				e.preventDefault();
				var focusedItemIdx = getFocusedItemIdx();
				if (focusedItemIdx > -1) {
					handleItemClick(queryItemsRef.current[focusedItemIdx]);
				}
			}
		} catch (e) {
			console.error(e);
		}

	};

	useEffect(() => {
		document.addEventListener('click', handleClick);
		document.addEventListener('keydown', handleKeyDownEvent)
		return () => {
			document.removeEventListener('click', handleClick);
			document.removeEventListener('keydown', handleKeyDownEvent);
		}
	}, []);

	const toggleVisibleState = (ev: React.MouseEvent) => {
		if (!disabled) {
			if (!isDescendantOfClassName("blue-orange-dropdown-remove-selection", ev.target as HTMLElement)) {
				if (visibleRef.current) {
					setVisible(false);
				} else {
					setBlockMouseClick(true);
					setTimeout(() => {
						setBlockMouseClick(false);
					}, 500)
					setVisible(true);
					handleFilterChange("");
				}
			}
		} else {
			setVisible(false);
		}

	}

	const updateModifiedItems = (item: DropdownItemObj, modItems: Array<DropdownItemObj>) => {
		setModifiedItems(modItems.map(obj => {
			if (obj.reference === item.reference) {
				return item;
			}
			return obj;
		}));
	}

	const updateSelectedItems = (item: DropdownItemObj, modSelectedItems: Array<DropdownItemObj>) => {
		if (selectedItems.indexOf(item) < 0 && item.selected) {
			selectedItems.push(item);
			setSelectedItems(selectedItems);
		} else if (selectedItems.indexOf(item) >= 0 && !item.selected) {
			selectedItems.splice(selectedItems.indexOf(item), 1);
		}
		if (onItemsSelected) {
			onItemsSelected(selectedItems);
		}
	}

	const removeSelectedItems = (item: DropdownItemObj) => {
		if (selectedItems.indexOf(item) >= 0) {
			selectedItems.splice(selectedItems.indexOf(item), 1);
		}
	}

	const handleItemClick = (item: DropdownItemObj) => {
		if (!item.disabled) {
			var modSelectedItems = selectedItems;
			var modItems = modifiedItems;
			if (!allowMultipleSelection) {
				modSelectedItems = [];
				modItems.forEach(item => {
					item.selected = false;
				})
				setSelectedValue(item)
				item.selected = true;
			} else {
				item.selected = !item.selected
			}
			updateModifiedItems(item, modItems);
			updateSelectedItems(item, modSelectedItems);
			handleChangeValidation(item);
			setLastUpdated(new Date())
			if (closeOnClick && !allowMultipleSelection) {
				setVisible(false);
			}
		}
	}

	const handleFilterChange = (query: string) => {
		if (query == "" || query == undefined) {
			var queryItems = modifiedItems;
			queryItems.forEach(item => item.focused = false);
			for (let item of queryItems) {
				if (item.type !== DropdownItemType.HEADING && !item.disabled) {
					item.focused = true
					break;
				}
			}
			setQueryItems(queryItems);
			queryItemsRef.current = queryItems;
		} else {
			const fuse = new Fuse(modifiedItems.filter(item =>
				item.type != DropdownItemType.HEADING), fuseOptions);
			const queryItems = fuse.search(query).map(fuseItem => fuseItem.item);
			if (queryItems.length <= 0) {
				setQueryItems([{
					label: "No items found..",
					reference: "-1",
					selected: false,
					disabled: true,
					type: DropdownItemType.TEXT
				}])
				queryItemsRef.current = [{
					label: "No items found..",
					reference: "-1",
					selected: false,
					disabled: true,
					type: DropdownItemType.TEXT
				}];
			} else {
				queryItems.forEach(item => item.focused = false);
				queryItems[0].focused = true;
				setQueryItems(queryItems);
				queryItemsRef.current = queryItems;
			}
		}
	}

	const removeSelectedItem = (ev: any, selectedItem: DropdownItemObj) => {
		ev.preventDefault();
		handleItemClick(selectedItem);
	}

	return (
		<div className="blue-orange-dropdown-cont">
			{label &&
				<div className={"blue-orange-default-input-label-cont" + (isError ? " blue-orange-default-input-label-cont-error" : "")} style={labelStyle}>
					{label}
					{help && <HelpIcon label={help}></HelpIcon>}
					{required && <RequiredIcon></RequiredIcon>}
				</div>
			}
			<div ref={inputRef} className={"blue-orange-dropdown" + (isError ? " blue-orange-dropdown-error" : "")} style={style} onClick={(ev) => toggleVisibleState(ev)}>
				{!allowMultipleSelection &&
					<>
						<div className="blue-orange-dropdown-selection">
							<DropdownItem item={selectedValue} displayedValue={true}></DropdownItem>
						</div>
						<div className="blue-orange-dropdown-icon">
							<Icon icon="arrow-down-s-line"></Icon>
						</div>
					</>
				}
				{allowMultipleSelection && selectedItems.length > 0 &&
					<>
						<div className="blue-orange-dropdown-selection-multiple-selection">
							{selectedItems.map((item, index) => (
								<div key={index + "-" + item.label} className="blue-orange-dropdown-selection-multiple-selection-tag">
									<DropdownItem item={item} displayedValue={true}></DropdownItem>
									<div className="blue-orange-dropdown-remove-selection" onClick={(ev) => {removeSelectedItem(ev, item)}}>
										<Icon icon="close-line"></Icon>
									</div>
								</div>
							))}
						</div>
						<div className="blue-orange-dropdown-icon">
							<Icon icon="arrow-down-s-line"></Icon>
						</div>
					</>
				}
				{allowMultipleSelection && selectedItems.length <= 0 &&
					<Input placeholder={placeholder} disabled={disabled} style={{border: "transparent", height: "40px",pointerEvents: "none"}}></Input>
				}
			</div>
			<InputValidationMessage result={validationResult}></InputValidationMessage>
			{/* stays behind in the caller's tree so the portalled popup can still read the theme it was written inside */}
			<span ref={anchorRef} style={{display: "none"}} aria-hidden="true"></span>
			{visible && typeof document !== "undefined" && createPortal(
				<div ref={dropdownRef} className={"blue-orange-dropdown-window shadow" + themeClass + (contextClassName ? " " + contextClassName : "")} style={dropdownWindowStyle}>
					{filter &&
						<div className="blue-orange-dropdown-window-filter-cont">
							<Input placeholder={"Filter..."} style={{height: "32px", fontSize: "14px"}} disabled={disabled} onChange={handleFilterChange} focus={true}></Input>
						</div>
					}
					<div style={dropdownItemStyle}>
						{queryItems.map((item, index) => (
							<DropdownItemStyle key={index} item={item} update={lastUpdated}>
								{allowMultipleSelection && item.type != DropdownItemType.HEADING &&
									<div className="blue-orange-dropdown-item-check-cont" onClick={() => handleItemClick(item)}>
										<Checkbox checked={item.selected} readonly={true} update={lastUpdated}></Checkbox>
									</div>
								}
								<div className="blue-orange-dropdown-item-el-cont">
									<DropdownItem item={item} onClick={handleItemClick}></DropdownItem>
								</div>
								{item.selected &&
									<div className="blue-orange-dropdown-item-selected-cont">
										<Icon icon="check-line"></Icon>
									</div>
								}
							</DropdownItemStyle>
						))}
					</div>
				</div>,
				// Portalled to the body so an ancestor with a transform, filter, will-change or
				// contain — a modal or drawer card mid-animation, a virtualised panel — cannot become
				// the containing block for the fixed popup and re-base the viewport coordinates it
				// was positioned with.
				document.body
			)}
		</div>


	)
}