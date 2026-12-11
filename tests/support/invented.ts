// Invented owners and invented facts for tests. No real person's words.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/core/intake.js";
import { folderAt } from "../../src/folder/paths.js";

export const inventedEnvelope: Envelope = {
	memento: "0.0.0-test",
	config: "none",
	commit: "none",
	host: "test",
	model: "none",
};

export function scratchFolder() {
	return folderAt(mkdtempSync(join(tmpdir(), "memento-test-")));
}

/** A small deterministic generator, so property tests repeat exactly. */
export function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
