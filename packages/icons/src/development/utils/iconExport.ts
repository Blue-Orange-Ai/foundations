import type {IconName} from "../../generated/iconNames";
import {getIconPath, loadIcons} from "../../utils/iconLoader";

export interface IconAppearance {
	size: number;
	/** Empty for the surrounding text colour. */
	color: string;
}

/** The JSX that draws the icon as it is being shown, leaving out props that match the defaults. */
export const toJsx = (name: IconName, {size, color}: IconAppearance): string =>
	`<Icon icon="${name}" width="${size}px"${color ? ` color="${color}"` : ""} />`;

export const toSvg = async (name: IconName, {size, color}: IconAppearance): Promise<string> => {
	await loadIcons([name]);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="${color || "currentColor"}"><path d="${getIconPath(name)}"/></svg>`;
};

const download = (blob: Blob, filename: string): void => {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	link.click();
	// Revoking in the same task can cancel the download.
	setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const downloadSvg = async (name: IconName, appearance: IconAppearance): Promise<void> =>
	download(new Blob([await toSvg(name, appearance)], {type: "image/svg+xml"}), `${name}.svg`);

export const downloadPng = async (name: IconName, appearance: IconAppearance): Promise<void> => {
	const image = new Image();
	image.src = `data:image/svg+xml,${encodeURIComponent(await toSvg(name, appearance))}`;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = appearance.size;
	canvas.height = appearance.size;
	canvas.getContext("2d")!.drawImage(image, 0, 0, appearance.size, appearance.size);
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
	if (!blob) {
		throw new Error("The browser could not encode the PNG.");
	}
	download(blob, `${name}.png`);
};
