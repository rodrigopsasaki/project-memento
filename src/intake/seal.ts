// Sealing: the chain's head, written beside the log, and an export of both to a directory someone names.
// Nothing is sent anywhere. Where sealed copies live is the owner's decision.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { head, IntakeRefusal, readLog, verifyChain } from "./log.js";

export interface Seal {
	readonly seq: number;
	readonly hash: string;
	readonly records: number;
}

export function seal(logPath: string, sealPath: string): Seal {
	const read = readLog(logPath);
	if (read.torn !== undefined)
		throw new IntakeRefusal("The intake log's last line is torn; it cannot be sealed.");
	if (read.lines.length === 0) throw new IntakeRefusal("The intake log is empty; there is nothing to seal.");
	const breaks = verifyChain(read.lines);
	const first = breaks[0];
	if (first !== undefined)
		throw new IntakeRefusal(`The chain breaks at record ${first.seq}: ${first.because}.`);
	const top = head(read.lines);
	const result: Seal = { seq: top.seq, hash: top.hash, records: read.lines.length };
	mkdirSync(dirname(sealPath), { recursive: true });
	writeFileSync(sealPath, `${JSON.stringify(result)}\n`);
	return result;
}

export function exportTo(logPath: string, sealPath: string, destination: string): Seal {
	const result = seal(logPath, sealPath);
	mkdirSync(destination, { recursive: true });
	for (const file of [logPath, sealPath]) {
		const target = join(destination, basename(file));
		if (existsSync(target)) throw new IntakeRefusal(`${target} already exists; export never overwrites.`);
		copyFileSync(file, target);
	}
	return result;
}
