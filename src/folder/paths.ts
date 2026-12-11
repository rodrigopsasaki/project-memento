import { join } from "node:path";

export interface Folder {
	readonly root: string;
	readonly log: string;
	readonly seal: string;
	readonly state: string;
	readonly config: string;
}

export function folderAt(root: string): Folder {
	const base = join(root, ".memento");
	return {
		root,
		log: join(base, "intake", "log.jsonl"),
		seal: join(base, "intake", "head.json"),
		state: join(base, "state.json"),
		config: join(base, "config.json"),
	};
}
