// The intake record: every input, verbatim (decision 0003). Bodies keep the exact text received as a string,
// never a re-serialised object, so a later version can replay exactly what an earlier one was given.
import { z } from "zod";

export const GENESIS = "genesis";

const text = z.string();
const hash = z.string().regex(/^[0-9a-f]{64}$/);

export const Envelope = z.strictObject({
	memento: text.min(1),
	config: z.union([hash, z.literal("none")]),
	commit: z.union([z.string().regex(/^[0-9a-f]{7,64}$/), z.literal("none")]),
	host: text.min(1),
	model: text.min(1),
});
export type Envelope = z.infer<typeof Envelope>;

export const IntakeBody = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("hook"), hook: text.min(1), payload: text }),
	z.strictObject({ kind: z.literal("tool-call"), tool: text.min(1), args: text }),
	z.strictObject({ kind: z.literal("tool-output"), tool: text.min(1), output: text }),
	z.strictObject({ kind: z.literal("owner-answer"), offer: text.min(1), answer: text }),
	z.strictObject({ kind: z.literal("clock"), iso: z.iso.datetime() }),
	z.strictObject({ kind: z.literal("seed"), seed: text.min(1) }),
	z.strictObject({
		kind: z.literal("enola"),
		command: text.min(1),
		exit: z.int(),
		stdout: text,
		stderr: text,
	}),
	z.strictObject({
		kind: z.literal("file"),
		path: text.min(1),
		committedBy: text.min(1),
		commit: z.union([z.string().regex(/^[0-9a-f]{7,64}$/), z.literal("none")]),
		contents: text,
	}),
	z.strictObject({ kind: z.literal("output"), to: text.min(1), body: text }),
	/** One commit of a repository's history, exactly as `git log` printed it (src/core/history.ts). */
	z.strictObject({
		kind: z.literal("commit"),
		repository: text.min(1),
		sha: z.string().regex(/^[0-9a-f]{40,64}$/),
		raw: text,
	}),
	/** One question the night put to a model, and the raw answer, verbatim (invariant 3). */
	z.strictObject({
		kind: z.literal("model"),
		night: text.min(1),
		stage: text.min(1),
		key: text.min(1),
		about: text,
		adapter: text.min(1),
		model: text.min(1),
		prompt: text,
		exit: z.int(),
		response: text,
		stderr: text,
	}),
	/** A night begins with the settings it runs on, and ends when its morning is ready. */
	z.discriminatedUnion("phase", [
		z.strictObject({ kind: z.literal("night"), phase: z.literal("start"), params: text }),
		z.strictObject({ kind: z.literal("night"), phase: z.literal("end"), night: text.min(1) }),
	]),
]);
export type IntakeBody = z.infer<typeof IntakeBody>;
export type IntakeKind = IntakeBody["kind"];

/** A record as written: its place in the chain, its envelope and its body. */
export const IntakeRecord = z.strictObject({
	seq: z.int().min(0),
	prev: z.union([hash, z.literal(GENESIS)]),
	hash,
	envelope: Envelope,
	body: IntakeBody,
});
export type IntakeRecord = z.infer<typeof IntakeRecord>;

/**
 * A record removed by hand. It keeps its place in the chain and its original hash, so the records after it
 * still link, and it says who removed it and why. Its content is gone and cannot be checked.
 */
export const RemovedRecord = z.strictObject({
	seq: z.int().min(0),
	prev: z.union([hash, z.literal(GENESIS)]),
	hash,
	removed: z.strictObject({ by: text.min(1), because: text.min(1) }),
});
export type RemovedRecord = z.infer<typeof RemovedRecord>;

export const IntakeLine = z.union([IntakeRecord, RemovedRecord]);
export type IntakeLine = z.infer<typeof IntakeLine>;

export function isRemoved(line: IntakeLine): line is RemovedRecord {
	return "removed" in line;
}

/** The text a record's hash is taken over: everything but the hash itself, canonical. */
export function hashedText(seq: number, prev: string, envelope: Envelope, body: IntakeBody): string {
	return JSON.stringify([seq, prev, sortedEntries(envelope), sortedEntries(body)]);
}

function sortedEntries(value: Readonly<Record<string, unknown>>): [string, unknown][] {
	return Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
