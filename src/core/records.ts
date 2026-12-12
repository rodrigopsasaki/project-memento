// The record schema (plan section 4). Each record is a zod schema and a discriminated union, so a state the
// design forbids cannot be constructed.
import { z } from "zod";

const text = z.string().min(1);
const id = z.string().regex(/^[a-z]+-[A-Za-z0-9._:-]+$/);
const hash = z.string().min(1);

/** Enola 0.5.7's stamp statuses, as `enola locate --help` lists them. "present" is Enola's, not the plan's. */
export const StampStatus = z.enum(["current", "rewritten", "moved", "present", "gone", "ambiguous"]);
export type StampStatus = z.infer<typeof StampStatus>;

/** What everything else attaches to: an Enola stamp for a symbol, or a path. Structure is given, never learned. */
export const Anchor = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("stamp"),
		id: text,
		name: text,
		symbolKind: text,
		bodyHash: hash.optional(),
		innerHash: hash.optional(),
		declarationHash: hash.optional(),
		lines: z.tuple([z.int().min(1), z.int().min(1)]).optional(),
		status: StampStatus.optional(),
	}),
	z.strictObject({ kind: z.literal("path"), path: text }),
]);
export type Anchor = z.infer<typeof Anchor>;

/** Whose words are whose (invariant 4): four different things, stored as such. */
export const Source = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("owner"), owner: text, verbatim: text }),
	z.strictObject({
		kind: z.literal("file"),
		path: text,
		author: text,
		committedBy: text,
		commit: z.string().min(1),
	}),
	z.strictObject({ kind: z.literal("agent-reading"), agent: text }),
	z.strictObject({ kind: z.literal("night-proposal"), proposal: id }),
]);
export type Source = z.infer<typeof Source>;

export const Authority = z.enum(["owner-word", "landed-file", "agent-reading", "night-proposal"]);
export type Authority = z.infer<typeof Authority>;

export function authorityOf(source: Source): Authority {
	switch (source.kind) {
		case "owner":
			return "owner-word";
		case "file":
			return "landed-file";
		case "agent-reading":
			return "agent-reading";
		case "night-proposal":
			return "night-proposal";
	}
}

/** Only the owner's word and a landed file may bind (plan 4.3). */
export function mayBind(authority: Authority): boolean {
	return authority === "owner-word" || authority === "landed-file";
}

export const EventKind = z.enum([
	"said",
	"did",
	"saw",
	"offered",
	"answered",
	"declared",
	"ran",
	"outcome",
	"structure-changed",
	"file-landed",
	"slept",
]);
export const Actor = z.enum(["owner", "agent", "hook", "sleep", "memento", "committer"]);

export const Event = z.strictObject({
	id,
	intake: z.int().min(0),
	episode: id.nullable(),
	at: z.iso.datetime().nullable(),
	kind: EventKind,
	actor: Actor,
	body: z.string(),
	anchors: z.array(Anchor),
});
export type Event = z.infer<typeof Event>;

export const Episode = z.strictObject({
	id,
	start: z.iso.datetime().nullable(),
	end: z.iso.datetime().nullable(),
	place: z.strictObject({ repository: z.string(), branch: z.string(), directory: z.string() }),
	participants: z.strictObject({ owner: z.string(), agent: z.string(), model: z.string() }),
});
export type Episode = z.infer<typeof Episode>;

/** A leg names something a record rests on: an event, or another declaration. */
export const Leg = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("event"), id }),
	z.strictObject({ kind: z.literal("declaration"), id }),
]);
export type Leg = z.infer<typeof Leg>;

/** Decision 0005: a set of legs that must all hold. A record may have several, and stands while one is whole. */
export const Justification = z.strictObject({ legs: z.array(Leg).min(1) });
export type Justification = z.infer<typeof Justification>;

export const Scope = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("node"), anchor: Anchor }),
	z.strictObject({ kind: z.literal("kind"), query: text }),
	z.strictObject({ kind: z.literal("everywhere") }),
]);
export type Scope = z.infer<typeof Scope>;

/** The moves of the decision door (plan 5.3). */
export const Move = z.discriminatedUnion("move", [
	z.strictObject({ move: z.literal("new") }),
	z.strictObject({ move: z.literal("replaces"), target: id }),
	z.strictObject({ move: z.literal("overrules"), target: id, reason: text }),
	z.strictObject({ move: z.literal("excepts"), target: id }),
	z.strictObject({ move: z.literal("defers"), revisit: text }),
	z.strictObject({ move: z.literal("retires"), target: id }),
]);
export type Move = z.infer<typeof Move>;

export const DecisionBody = z.strictObject({
	statement: text,
	move: Move,
	touches: z.array(text),
	reason: z.string(),
});

const envelopeFields = {
	id,
	form: z.literal("decision"),
	words: text,
	when: z.iso.datetime().nullable(),
	episode: id.nullable(),
	anchors: z.array(Anchor),
	scope: Scope,
	justifications: z.array(Justification).min(1),
	retireWhen: z.string().nullable(),
	body: DecisionBody,
};

/**
 * A declaration: the envelope of plan 5.1 with a decision body. Whether it binds is part of its type: only the
 * owner's word or a landed file can carry binding: true.
 */
export const Declaration = z.discriminatedUnion("binding", [
	z.strictObject({
		...envelopeFields,
		binding: z.literal(true),
		declaredBy: z.discriminatedUnion("kind", [Source.options[0], Source.options[1]]),
	}),
	z.strictObject({
		...envelopeFields,
		binding: z.literal(false),
		declaredBy: Source,
	}),
]);
export type Declaration = z.infer<typeof Declaration>;

export const Family = z.enum([
	"episodic",
	"structural",
	"social",
	"semantic",
	"causal",
	"procedural",
	"teleological",
	"normative",
	"prospective",
	"justificatory",
	"contextual",
	"provenancial",
	"analogical",
]);
export type Family = z.infer<typeof Family>;

export const Writer = z.enum(["door", "door-move", "hook", "sleep", "enola", "file", "automatic"]);
export type Writer = z.infer<typeof Writer>;

export const RelationName = z.enum([
	"touched",
	"structural",
	"owns",
	"governs",
	"replaces",
	"overrules",
	"excepts",
	"against",
	"same",
	"step",
	"fixes",
	"caused",
	"serves",
	"owes",
	"rests-on",
	"lifted-from",
	"bears-on",
]);
export type RelationName = z.infer<typeof RelationName>;

export const Edge = z.strictObject({
	id,
	relation: RelationName,
	family: Family,
	from: text,
	to: text,
	writtenBy: Writer,
	legs: z.array(Leg),
	state: z.enum(["live", "out"]),
	note: z.string().nullable(),
});
export type Edge = z.infer<typeof Edge>;

export const OutcomeResult = z.enum(["held", "failed", "deviated", "already-knew"]);
export type OutcomeResult = z.infer<typeof OutcomeResult>;

export const Outcome = z.strictObject({
	id,
	declaration: id,
	episode: id.nullable(),
	result: OutcomeResult,
	note: z.string(),
	stoodOn: z.array(id),
});
export type Outcome = z.infer<typeof Outcome>;

/** Decision 0008: four things, read separately. There is no combined score, and the schema admits no fifth key. */
export const Standing = z.strictObject({
	authority: Authority,
	evidence: z.strictObject({
		justifications: z.int().min(0),
		whole: z.int().min(0),
		status: z.enum(["whole", "look-again", "out"]),
	}),
	applicability: z.strictObject({
		scope: Scope,
		stampStatus: StampStatus.nullable(),
		retireWhen: z.string().nullable(),
		live: z.boolean(),
	}),
	effectiveness: z.strictObject({
		held: z.int().min(0),
		failed: z.int().min(0),
		deviated: z.int().min(0),
		alreadyKnew: z.int().min(0),
	}),
});
export type Standing = z.infer<typeof Standing>;
