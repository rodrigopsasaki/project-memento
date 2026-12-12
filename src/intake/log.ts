// The intake log: an append-only JSONL file. Append opens the file for appending only; nothing here truncates
// it. The one rewrite is removeByHand, a deliberate act that leaves a marker in the record's place.
import { createHash } from "node:crypto";
import {
	closeSync,
	existsSync,
	fsyncSync,
	mkdirSync,
	openSync,
	readFileSync,
	renameSync,
	unlinkSync,
	writeSync,
} from "node:fs";
import { dirname } from "node:path";
import {
	type Envelope,
	GENESIS,
	hashedText,
	type IntakeBody,
	IntakeLine,
	type IntakeRecord,
	isRemoved,
} from "../core/intake.js";

/** A refusal is a sentence, never a stack trace. */
export class IntakeRefusal extends Error {
	override readonly name = "IntakeRefusal";
}

export interface TornLine {
	readonly lineNumber: number;
	readonly text: string;
}

export interface LogRead {
	readonly lines: readonly IntakeLine[];
	/** A last line with no newline after it: a write that did not finish. Reported, never dropped or repaired. */
	readonly torn: TornLine | undefined;
}

export function sha256(text: string): string {
	return createHash("sha256").update(text, "utf8").digest("hex");
}

export function recordHash(seq: number, prev: string, envelope: Envelope, body: IntakeBody): string {
	return sha256(hashedText(seq, prev, envelope, body));
}

/** Parse a log's text. Every line goes through the schema's guard. */
export function parseLog(text: string): LogRead {
	if (text === "") return { lines: [], torn: undefined };
	const raw = text.split("\n");
	const last = raw.pop();
	const lines: IntakeLine[] = [];
	raw.forEach((line, index) => {
		lines.push(parseLine(line, index + 1));
	});
	const torn = last === undefined || last === "" ? undefined : { lineNumber: raw.length + 1, text: last };
	return { lines, torn };
}

function parseLine(line: string, lineNumber: number): IntakeLine {
	let value: unknown;
	try {
		value = JSON.parse(line);
	} catch {
		throw new IntakeRefusal(`Intake line ${lineNumber} is not JSON, and only its last line may be torn.`);
	}
	const parsed = IntakeLine.safeParse(value);
	if (!parsed.success) {
		throw new IntakeRefusal(
			`Intake line ${lineNumber} is not an intake record: ${parsed.error.issues[0]?.message}.`,
		);
	}
	return parsed.data;
}

export function readLog(path: string): LogRead {
	if (!existsSync(path)) return { lines: [], torn: undefined };
	return parseLog(readFileSync(path, "utf8"));
}

export interface ChainBreak {
	readonly seq: number;
	readonly because: string;
}

/** Check that every record is in sequence, links to the one before it and has the hash of its own content. */
export function verifyChain(lines: readonly IntakeLine[]): ChainBreak[] {
	const breaks: ChainBreak[] = [];
	let prev = GENESIS;
	lines.forEach((line, index) => {
		if (line.seq !== index) breaks.push({ seq: line.seq, because: `expected sequence ${index}` });
		if (line.prev !== prev) breaks.push({ seq: line.seq, because: "does not link to the record before it" });
		if (!isRemoved(line) && recordHash(line.seq, line.prev, line.envelope, line.body) !== line.hash) {
			breaks.push({ seq: line.seq, because: "its content does not match its hash" });
		}
		prev = line.hash;
	});
	return breaks;
}

export function head(lines: readonly IntakeLine[]): { seq: number; hash: string } {
	const last = lines.at(-1);
	return last === undefined ? { seq: -1, hash: GENESIS } : { seq: last.seq, hash: last.hash };
}

/** Write one record at the end of the log, before anything interprets it. Returns the record as written. */
export function append(path: string, envelope: Envelope, body: IntakeBody): IntakeRecord {
	const [record] = appendMany(path, envelope, [body]);
	if (!record) throw new IntakeRefusal("No intake record was appended.");
	return record;
}

// Hooks and agent servers share a hash chain. Hold the same writer lock from reading its head
// through fsync, including during a manual removal. Never steal a live or uncertain lock.
function withWriter<T>(path: string, action: () => T): T {
	mkdirSync(dirname(path), { recursive: true });
	const lock = `${path}.writer`;
	const deadline = Date.now() + 10000;
	const wait = new Int32Array(new SharedArrayBuffer(4));
	let fd: number;
	for (;;) {
		try {
			fd = openSync(lock, "wx");
			break;
		} catch (error) {
			if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
			if (Date.now() >= deadline)
				throw new IntakeRefusal(
					`Intake writer busy. Check the PID in ${lock} before clearing an abandoned lock.`,
				);
			Atomics.wait(wait, 0, 0, 20);
		}
	}
	try {
		writeSync(fd, String(process.pid));
		return action();
	} finally {
		closeSync(fd);
		unlinkSync(lock);
	}
}

/**
 * Write several records at the end of the log in one go, in order, reading the log once. For imports of many
 * inputs at a time, such as a repository's history; each record is exactly what append would have written.
 */
export function appendMany(path: string, envelope: Envelope, bodies: readonly IntakeBody[]): IntakeRecord[] {
	if (bodies.length === 0) return [];
	return withWriter(path, () => appendLocked(path, envelope, bodies));
}

function appendLocked(path: string, envelope: Envelope, bodies: readonly IntakeBody[]): IntakeRecord[] {
	const read = readLog(path);
	if (read.torn !== undefined) {
		throw new IntakeRefusal(
			`The intake log's last line (${read.torn.lineNumber}) is torn, so nothing more is appended until someone looks at it by hand.`,
		);
	}
	let top = head(read.lines);
	const records: IntakeRecord[] = [];
	for (const body of bodies) {
		const seq = top.seq + 1;
		const record: IntakeRecord = {
			seq,
			prev: top.hash,
			hash: recordHash(seq, top.hash, envelope, body),
			envelope,
			body,
		};
		records.push(record);
		top = { seq, hash: record.hash };
	}
	mkdirSync(dirname(path), { recursive: true });
	const fd = openSync(path, "a");
	try {
		writeSync(fd, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
	return records;
}

/**
 * Remove a record's content by hand. The record keeps its place, its link and its original hash, and carries
 * who removed it and why. This is the only rewrite of the log, and it is never done by anything automatic.
 */
export function removeByHand(path: string, seq: number, by: string, because: string): void {
	withWriter(path, () => removeLocked(path, seq, by, because));
}

function removeLocked(path: string, seq: number, by: string, because: string): void {
	const read = readLog(path);
	if (read.torn !== undefined)
		throw new IntakeRefusal("The intake log's last line is torn; look at it first.");
	const target = read.lines[seq];
	if (target === undefined) throw new IntakeRefusal(`The intake log has no record ${seq}.`);
	if (isRemoved(target)) throw new IntakeRefusal(`Record ${seq} was already removed.`);
	const lines = read.lines.map((line) =>
		line.seq === seq ? { seq: line.seq, prev: line.prev, hash: line.hash, removed: { by, because } } : line,
	);
	const temp = `${path}.removing`;
	const fd = openSync(temp, "wx");
	try {
		writeSync(fd, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
	renameSync(temp, path);
}
