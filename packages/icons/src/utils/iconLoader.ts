import {iconShards} from "../generated/iconShards";
import type {IconName} from "../generated/iconNames";

const loadedPaths = new Map<string, string>();

const pendingShards = new Map<string, Promise<void>>();

const loadShard = (shard: string): Promise<void> => {
	let pending = pendingShards.get(shard);
	if (!pending) {
		pending = iconShards[shard]().then(
			({paths}) => {
				Object.entries(paths).forEach(([name, path]) => loadedPaths.set(name, path));
			},
			(error) => {
				// Forget the failure so the next icon to ask tries the network again.
				pendingShards.delete(shard);
				throw error;
			}
		);
		pendingShards.set(shard, pending);
	}
	return pending;
};

/** The path data of an icon, or undefined while it has not been loaded. */
export const getIconPath = (icon: IconName): string | undefined => loadedPaths.get(icon);

/**
 * Loads icons ahead of time. `<Icon>` loads what it needs by itself; call this
 * when an icon has to be there on the very first paint, or before rendering on a
 * server. Rejects if a chunk cannot be fetched.
 */
export const loadIcons = async (icons: readonly IconName[]): Promise<void> => {
	const shards = new Set(icons.map((icon) => icon.charAt(0)));
	await Promise.all([...shards].filter((shard) => Object.hasOwn(iconShards, shard)).map(loadShard));
	icons.filter((icon) => !loadedPaths.has(icon)).forEach((icon) => {
		console.error(`[foundations-icons] Unknown icon "${icon}".`);
	});
};

/** Loads every icon — around 480 KB gzipped, so meant for icon pickers and galleries. */
export const loadAllIcons = async (): Promise<void> => {
	await Promise.all(Object.keys(iconShards).map(loadShard));
};
