// The relation registry, first version (plan 4.4): seventeen entries as data. Each says its family, its
// endpoints, who may write it and when it goes out.
import type { Family, RelationName, Writer } from "./records.js";

export interface RelationEntry {
	readonly name: RelationName;
	readonly family: Family;
	readonly from: string;
	readonly to: string;
	readonly properties: string;
	readonly writtenBy: readonly Writer[];
	readonly goesOut: string;
}

export const REGISTRY: readonly RelationEntry[] = [
	{
		name: "touched",
		family: "episodic",
		from: "episode",
		to: "anchor",
		properties: "none",
		writtenBy: ["hook"],
		goesOut: "never",
	},
	{
		name: "structural",
		family: "structural",
		from: "anchor",
		to: "anchor",
		properties: "imports, calls, declares and the rest, taken from Enola as they are",
		writtenBy: ["enola"],
		goesOut: "absent from the next snapshot",
	},
	{
		name: "owns",
		family: "social",
		from: "person",
		to: "anchor",
		properties: "inherits down containment",
		writtenBy: ["file", "door"],
		goesOut: "the file changes",
	},
	{
		name: "governs",
		family: "normative",
		from: "declaration",
		to: "scope",
		properties: "inherits down; the narrower one wins",
		writtenBy: ["door"],
		goesOut: "retired; an orphaned anchor raises a question",
	},
	{
		name: "replaces",
		family: "episodic",
		from: "later declaration",
		to: "earlier declaration",
		properties: "chains; the earlier one goes out",
		writtenBy: ["door-move", "sleep"],
		goesOut: "never",
	},
	{
		name: "overrules",
		family: "justificatory",
		from: "declaration",
		to: "declaration",
		properties: "carries a reason",
		writtenBy: ["door-move"],
		goesOut: "the overruling one is retired",
	},
	{
		name: "excepts",
		family: "contextual",
		from: "narrow declaration",
		to: "wide declaration",
		properties: "scoped; the wide one still holds elsewhere",
		writtenBy: ["door-move", "sleep"],
		goesOut: "the scope is gone",
	},
	{
		name: "against",
		family: "justificatory",
		from: "declaration",
		to: "declaration",
		properties: "symmetric; shown, never settled by the system",
		writtenBy: ["sleep", "door"],
		goesOut: "the owner settles it",
	},
	{
		name: "same",
		family: "semantic",
		from: "said",
		to: "said",
		properties: "symmetric, not transitive",
		writtenBy: ["automatic", "sleep"],
		goesOut: "the owner says they differ",
	},
	{
		name: "step",
		family: "procedural",
		from: "runbook",
		to: "step",
		properties: "ordered; each step has an expected result",
		writtenBy: ["door"],
		goesOut: "the runbook is revised",
	},
	{
		name: "fixes",
		family: "causal",
		from: "runbook",
		to: "issue or cause",
		properties: "none",
		writtenBy: ["door"],
		goesOut: "either is retired",
	},
	{
		name: "caused",
		family: "causal",
		from: "cause",
		to: "effect",
		properties: "directional; never chained into new claims",
		writtenBy: ["door", "sleep"],
		goesOut: "its evidence is lost",
	},
	{
		name: "serves",
		family: "teleological",
		from: "thing",
		to: "purpose",
		properties: "none",
		writtenBy: ["door"],
		goesOut: "the purpose is retired",
	},
	{
		name: "owes",
		family: "prospective",
		from: "owner",
		to: "promise",
		properties: "a date or a condition",
		writtenBy: ["door", "door-move"],
		goesOut: "kept, broken or released",
	},
	{
		name: "rests-on",
		family: "provenancial",
		from: "any record",
		to: "event or declaration",
		properties: "every record has at least one",
		writtenBy: ["automatic"],
		goesOut: "a leg is out: look again",
	},
	{
		name: "lifted-from",
		family: "semantic",
		from: "general",
		to: "its specifics",
		properties: "none",
		writtenBy: ["sleep"],
		goesOut: "a specific is retired: look again",
	},
	{
		name: "bears-on",
		family: "contextual",
		from: "claim",
		to: "anchor or claim in another region",
		properties: "a bridge; a candidate only, shown as a hint, never binds",
		writtenBy: ["sleep"],
		goesOut: "it fades unused, or the owner dismisses it",
	},
];

export function entryFor(name: RelationName): RelationEntry {
	const entry = REGISTRY.find((candidate) => candidate.name === name);
	if (entry === undefined) throw new Error(`The registry has no relation ${name}.`);
	return entry;
}
