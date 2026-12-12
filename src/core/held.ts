// Journal to held: declarations, typed edges, and standing. The held fold reads only what the journal hands it
// for declarations and outcomes; navigation never reaches it (decision 0006, invariant 7).
import type { DeclarationInput, Journal, OutcomeInput, Rejection } from "./journal.js";
import {
	type Authority,
	authorityOf,
	Declaration,
	type Edge,
	type Event,
	type Justification,
	type Leg,
	mayBind,
	type Scope,
	type Standing,
} from "./records.js";
import { entryFor } from "./registry.js";

export interface HeldItem {
	readonly declaration: Declaration;
	readonly standing: Standing;
}

export interface Held {
	readonly items: readonly HeldItem[];
	readonly edges: readonly Edge[];
	readonly rejected: readonly Rejection[];
}

/** The part of the journal the held fold may read. Navigation is not in it. */
export type HeldInput = Pick<Journal, "events" | "declarations" | "outcomes"> & {
	/** Night proposals the owner said no to. Each is taken out for good. */
	readonly takenOut?: readonly string[];
};

function scopeText(scope: Scope): string {
	switch (scope.kind) {
		case "everywhere":
			return "everywhere";
		case "kind":
			return `kind:${scope.query}`;
		case "node":
			return scope.anchor.kind === "path" ? `path:${scope.anchor.path}` : `stamp:${scope.anchor.id}`;
	}
}

function edge(from: string, relation: Edge["relation"], to: string, legs: Leg[], note: string | null): Edge {
	const entry = entryFor(relation);
	return {
		id: `edge-${from}.${relation}.${to}`,
		relation,
		family: entry.family,
		from,
		to,
		writtenBy: relation === "governs" ? "door" : "door-move",
		legs,
		state: "live",
		note,
	};
}

function build(input: DeclarationInput): { declaration: Declaration } | { because: string } {
	const a = input.args;
	const declaredBy = a.declaredBy;
	const binding =
		"binding" in a ? a.binding && mayBind(authorityOf(declaredBy)) : mayBind(authorityOf(declaredBy));
	const own: Justification = { legs: [{ kind: "event", id: input.event }] };
	const given: Justification[] = a.justifications.map((legs) => ({ legs: [...legs] }));
	const candidate = {
		id: input.id,
		form: "decision",
		words: a.words,
		when: input.when,
		episode: input.episode,
		anchors: [...a.anchors],
		scope: a.scope,
		justifications: given.length > 0 ? given : [own],
		retireWhen: a.retireWhen,
		body: { statement: a.statement, move: a.move, touches: [...a.touches], reason: a.reason },
		binding,
		declaredBy,
	};
	const parsed = Declaration.safeParse(candidate);
	return parsed.success
		? { declaration: parsed.data }
		: { because: parsed.error.issues[0]?.message ?? "invalid" };
}

export function foldHeld(input: HeldInput): Held {
	const order: string[] = [];
	const declarations = new Map<string, Declaration>();
	const live = new Map<string, boolean>();
	const edges: Edge[] = [];
	const rejected: Rejection[] = [];

	const takeOut = (id: string): void => {
		live.set(id, false);
		for (const e of edges) if (e.from === id && e.relation === "governs") e.state = "out";
	};

	for (const entry of input.declarations) {
		const built = build(entry);
		if ("because" in built) {
			rejected.push({ intake: entry.intake, because: built.because });
			continue;
		}
		const d = built.declaration;
		const existing = declarations.get(d.id);
		if (existing !== undefined) {
			// A file read again. In the same words it is already held; in other words it replaces what was held.
			if (existing.words === d.words && existing.binding === d.binding) continue;
			takeOut(d.id);
			const revised: Declaration = { ...d, id: `${d.id}.r${entry.intake}` };
			declarations.set(revised.id, revised);
			order.push(revised.id);
			live.set(revised.id, true);
			edges.push(edge(revised.id, "replaces", d.id, [], "the file changed"));
			edges.push(edge(revised.id, "governs", scopeText(revised.scope), [], null));
			continue;
		}
		const move = d.body.move;
		if ("target" in move) {
			if (live.get(move.target) !== true) {
				rejected.push({
					intake: entry.intake,
					because: `${move.move} names ${move.target}, which is not live`,
				});
				continue;
			}
		}
		declarations.set(d.id, d);
		order.push(d.id);
		live.set(d.id, true);
		switch (move.move) {
			case "new":
				edges.push(edge(d.id, "governs", scopeText(d.scope), [], null));
				break;
			case "replaces":
				takeOut(move.target);
				edges.push(edge(d.id, "replaces", move.target, [], null));
				edges.push(edge(d.id, "governs", scopeText(d.scope), [], null));
				break;
			case "overrules":
				takeOut(move.target);
				edges.push(edge(d.id, "overrules", move.target, [], move.reason));
				edges.push(edge(d.id, "governs", scopeText(d.scope), [], null));
				break;
			case "excepts":
				edges.push(edge(d.id, "excepts", move.target, [], null));
				edges.push(edge(d.id, "governs", scopeText(d.scope), [], null));
				break;
			case "defers":
				edges.push(edge(d.id, "owes", `revisit:${move.revisit}`, [], null));
				break;
			case "retires":
				takeOut(move.target);
				break;
		}
	}

	for (const id of input.takenOut ?? []) if (live.has(id)) takeOut(id);

	const standingSet = supported(input.events, order, declarations, live);
	const items = order.flatMap((id) => {
		const d = declarations.get(id);
		if (d === undefined) return [];
		return [
			{
				declaration: d,
				standing: standingOf(d, live.get(id) === true, input.events, standingSet, input.outcomes),
			},
		];
	});
	return { items, edges, rejected };
}

/**
 * The declarations that stand: the least fixed point, so support has to be grounded in events. Two
 * declarations that only rest on each other do not stand.
 */
function supported(
	events: readonly Event[],
	order: readonly string[],
	declarations: ReadonlyMap<string, Declaration>,
	live: ReadonlyMap<string, boolean>,
): Set<string> {
	const eventIds = new Set(events.map((e) => e.id));
	const standing = new Set<string>();
	let changed = true;
	while (changed) {
		changed = false;
		for (const id of order) {
			if (standing.has(id) || live.get(id) !== true) continue;
			const d = declarations.get(id);
			if (d === undefined) continue;
			if (d.justifications.some((j) => j.legs.every((leg) => legHolds(leg, eventIds, standing)))) {
				standing.add(id);
				changed = true;
			}
		}
	}
	return standing;
}

function legHolds(leg: Leg, eventIds: ReadonlySet<string>, standing: ReadonlySet<string>): boolean {
	return leg.kind === "event" ? eventIds.has(leg.id) : standing.has(leg.id);
}

function standingOf(
	d: Declaration,
	isLive: boolean,
	events: readonly Event[],
	standingSet: ReadonlySet<string>,
	outcomes: readonly OutcomeInput[],
): Standing {
	const eventIds = new Set(events.map((e) => e.id));
	const whole = d.justifications.filter((j) =>
		j.legs.every((leg) => legHolds(leg, eventIds, standingSet)),
	).length;
	const status = whole === 0 ? "out" : whole === d.justifications.length ? "whole" : "look-again";
	const mine = outcomes.filter((o) => o.args.declaration === d.id);
	const count = (result: string): number => mine.filter((o) => o.args.result === result).length;
	const authority: Authority = authorityOf(d.declaredBy);
	const stamp =
		d.scope.kind === "node" && d.scope.anchor.kind === "stamp" ? (d.scope.anchor.status ?? null) : null;
	return {
		authority,
		evidence: { justifications: d.justifications.length, whole, status },
		applicability: { scope: d.scope, stampStatus: stamp, retireWhen: d.retireWhen, live: isLive },
		effectiveness: {
			held: count("held"),
			failed: count("failed"),
			deviated: count("deviated"),
			alreadyKnew: count("already-knew"),
		},
	};
}

/** True when a held item can be relied on now: not taken out, and one of its justifications whole. */
export function stands(item: HeldItem): boolean {
	return item.standing.applicability.live && item.standing.evidence.status !== "out";
}
