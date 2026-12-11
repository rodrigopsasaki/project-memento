// The derived state: one file, rebuilt from intake alone, disposable (invariant 1).
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { canonicalJson } from "../core/canonical.js";
import { readDecisionRecords } from "../core/decision-record.js";
import { fold } from "../core/fold.js";
import type { IntakeLine } from "../core/intake.js";
import type { FileReader } from "../core/journal.js";
import { IntakeRefusal, parseLog, readLog, sha256, verifyChain } from "../intake/log.js";
import type { Folder } from "./paths.js";

export interface Rebuilt {
	readonly text: string;
	readonly hash: string;
}

export function stateOf(lines: readonly IntakeLine[], readFile: FileReader = readDecisionRecords): Rebuilt {
	const breaks = verifyChain(lines);
	const first = breaks[0];
	if (first !== undefined)
		throw new IntakeRefusal(`The chain breaks at record ${first.seq}: ${first.because}.`);
	const text = `${canonicalJson(fold(lines, readFile))}\n`;
	return { text, hash: sha256(text) };
}

/** Delete the derived state and rebuild it from intake alone. */
export function rebuild(folder: Folder): Rebuilt {
	if (existsSync(folder.state)) rmSync(folder.state);
	const read = readLog(folder.log);
	const rebuilt = stateOf(read.lines);
	mkdirSync(dirname(folder.state), { recursive: true });
	writeFileSync(folder.state, rebuilt.text);
	return rebuilt;
}

/** Rebuild the same log text twice, from scratch each time, and say whether the results are identical. */
export function checkTwice(logText: string): { identical: boolean; first: Rebuilt; second: Rebuilt } {
	const first = stateOf(parseLog(logText).lines);
	const second = stateOf(parseLog(logText).lines);
	return { identical: first.text === second.text && first.hash === second.hash, first, second };
}
