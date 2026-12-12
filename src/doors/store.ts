// The store as the doors see it: every call is written to intake before it is handled, the state is folded
// from intake, and every answer is written back as an output. No model is called here.

import { z } from "zod";
import { fold, type State } from "../core/fold.js";
import { type HeldItem, stands } from "../core/held.js";
import type { Envelope } from "../core/intake.js";
import { DeclareArgs, OutcomeArgs } from "../core/journal.js";
import type { Edge, Scope } from "../core/records.js";
import { WalkTools } from "../core/walks.js";
import type { Folder } from "../folder/paths.js";
import { rebuild } from "../folder/state.js";
import { append, readLog } from "../intake/log.js";
import { walkDoor } from "./walk.js";

export const WhereArgs = z.strictObject({ anchor: z.string().default("") });
export const FollowArgs = z.strictObject({ from: z.string().min(1) });

export interface Answer {
	readonly ok: boolean;
	readonly text: string;
}

export function scopeCovers(scope: Scope, anchor: string): boolean {
	if (scope.kind === "everywhere" || scope.kind === "kind") return true;
	if (scope.anchor.kind === "stamp") return false;
	const at = scope.anchor.path.replace(/\/$/, "");
	return anchor === at || anchor.startsWith(`${at}/`) || at === "";
}

function standingLine(item: HeldItem): string {
	const s = item.standing;
	const e = s.effectiveness;
	const mark = !stands(item) ? "out" : item.declaration.binding ? "binds" : "shown, does not bind";
	return [
		`${item.declaration.id} [${mark}]`,
		`authority: ${s.authority}`,
		`evidence: ${s.evidence.status} (${s.evidence.whole} of ${s.evidence.justifications} justifications whole)`,
		`applicability: ${s.applicability.live ? "live" : "taken out"}${s.applicability.stampStatus ? `, stamp ${s.applicability.stampStatus}` : ""}`,
		`effectiveness: held ${e.held}, failed ${e.failed}, deviated ${e.deviated}, already knew ${e.alreadyKnew}`,
	].join(" · ");
}

export class Store {
	constructor(
		private readonly folder: Folder,
		private readonly envelope: () => Envelope,
		private readonly checkout = folder.root,
	) {}

	state(): State {
		return fold(readLog(this.folder.log).lines);
	}

	/** Write the call to intake, handle it, write the answer to intake, return it. */
	call(tool: string, args: unknown): Answer {
		const raw = JSON.stringify(args ?? {});
		const record = append(this.folder.log, this.envelope(), { kind: "tool-call", tool, args: raw });
		const answer = this.handle(tool, record.seq, args ?? {});
		append(this.folder.log, this.envelope(), { kind: "output", to: `mcp:${tool}`, body: answer.text });
		if (tool === "declare" || tool === "outcome") rebuild(this.folder);
		return answer;
	}

	private handle(tool: string, seq: number, args: unknown): Answer {
		if (Object.hasOwn(WalkTools, tool)) {
			try {
				return walkDoor(tool, args, seq, this.checkout, this.state().navigation.trails, (body) =>
					append(this.folder.log, this.envelope(), body),
				);
			} catch (error) {
				return { ok: false, text: error instanceof Error ? error.message : String(error) };
			}
		}
		switch (tool) {
			case "where":
				return this.where(args);
			case "declare":
				return this.declare(seq, args);
			case "follow":
				return this.follow(args);
			case "outcome":
				return this.outcome(seq, args);
			default:
				return { ok: false, text: `Memento has no tool ${tool}.` };
		}
	}

	private where(args: unknown): Answer {
		const parsed = WhereArgs.safeParse(args);
		if (!parsed.success) return { ok: false, text: `where: ${parsed.error.issues[0]?.message}` };
		const anchor = parsed.data.anchor.replace(/^\.\//, "");
		const all = this.state().held.items.filter(
			(item) => stands(item) && scopeCovers(item.declaration.scope, anchor),
		);
		// A night proposal is only ever a question (invariant 5). It is never listed as something held.
		const questions = all.filter((item) => item.standing.authority === "night-proposal");
		const here = all.filter((item) => item.standing.authority !== "night-proposal");
		// Presentation depends on who asks and what they already know; enforcement does not (decision 0007).
		const known = here.filter((item) => item.standing.effectiveness.alreadyKnew > 0);
		const shown = here.filter((item) => item.standing.effectiveness.alreadyKnew === 0);
		const atAnchor = here.filter((item) => item.declaration.scope.kind === "node");
		const lines = [`Held at ${anchor === "" ? "the repository" : anchor} and above it: ${here.length}.`];
		for (const item of shown) lines.push(`- ${item.declaration.body.statement}\n  ${standingLine(item)}`);
		if (known.length > 0) {
			lines.push("Already known to you, listed only by name:");
			for (const item of known) lines.push(`- ${item.declaration.id}: ${item.declaration.body.statement}`);
		}
		if (atAnchor.length === 0) lines.push("Missing: nothing is held for this anchor itself, only above it.");
		if (questions.length === 0) lines.push("Open questions: none.");
		else {
			lines.push("Open questions from the night, for the owner to answer, binding nothing:");
			for (const item of questions)
				lines.push(
					`- ${item.declaration.declaredBy.kind === "night-proposal" ? item.declaration.declaredBy.proposal : item.declaration.id}: ${item.declaration.body.statement}`,
				);
		}
		return { ok: true, text: lines.join("\n") };
	}

	private declare(seq: number, args: unknown): Answer {
		const parsed = DeclareArgs.safeParse(args);
		if (!parsed.success) {
			return {
				ok: false,
				text: `Not declared: ${parsed.error.issues[0]?.message}. A declaration needs the owner's words verbatim, or is an agent-reading that never binds.`,
			};
		}
		if (parsed.data.offer?.answer === "no") {
			return {
				ok: true,
				text: `Kept the owner's no for ${parsed.data.offer.key}. It will not be offered again.`,
			};
		}
		const state = this.state();
		const id = `dec-${seq}`;
		const item = state.held.items.find((candidate) => candidate.declaration.id === id);
		if (item === undefined) {
			const why = state.held.rejected.find((r) => r.intake === seq)?.because ?? "it was not held";
			return { ok: false, text: `Not declared: ${why}.` };
		}
		return { ok: true, text: `Declared ${id}: ${item.declaration.body.statement}\n${standingLine(item)}` };
	}

	private follow(args: unknown): Answer {
		const parsed = FollowArgs.safeParse(args);
		if (!parsed.success) return { ok: false, text: `follow: ${parsed.error.issues[0]?.message}` };
		const state = this.state();
		const from = parsed.data.from;
		const item = state.held.items.find((candidate) => candidate.declaration.id === from);
		if (item === undefined) return { ok: false, text: `Nothing held is called ${from}.` };
		const touching = state.held.edges.filter((edge) => edge.from === from || edge.to === from);
		const byFamily = new Map<string, number>();
		for (const edge of touching) byFamily.set(edge.family, (byFamily.get(edge.family) ?? 0) + 1);
		const lines = [`${item.declaration.body.statement}`, standingLine(item), "Relations:"];
		for (const edge of touching) lines.push(`- ${this.edgeLine(edge, from, state)}`);
		for (const justification of item.declaration.justifications) {
			lines.push(`- rests on: ${justification.legs.map((leg) => `${leg.kind} ${leg.id}`).join(" and ")}`);
		}
		lines.push(
			`Exits by family: ${[...byFamily].map(([family, n]) => `${family} ${n}`).join(", ") || "none"}.`,
		);
		return { ok: true, text: lines.join("\n") };
	}

	private edgeLine(edge: Edge, from: string, state: State): string {
		const other = edge.from === from ? edge.to : edge.from;
		const direction = edge.from === from ? `${edge.relation} →` : `← ${edge.relation}`;
		const otherItem = state.held.items.find((candidate) => candidate.declaration.id === other);
		const note = edge.note ? ` (${edge.note})` : "";
		return otherItem === undefined
			? `${direction} ${other}${note} [${edge.family}, ${edge.state}]`
			: `${direction} ${other}${note} [${edge.family}, ${edge.state}] ${otherItem.declaration.body.statement}\n  ${standingLine(otherItem)}`;
	}

	private outcome(seq: number, args: unknown): Answer {
		const parsed = OutcomeArgs.safeParse(args);
		if (!parsed.success) return { ok: false, text: `outcome: ${parsed.error.issues[0]?.message}` };
		const item = this.state().held.items.find(
			(candidate) => candidate.declaration.id === parsed.data.declaration,
		);
		if (item === undefined)
			return {
				ok: false,
				text: `Nothing held is called ${parsed.data.declaration}; the outcome is kept in intake only.`,
			};
		return {
			ok: true,
			text: `Recorded ${parsed.data.result} for ${item.declaration.id} (out-${seq}).\n${standingLine(item)}`,
		};
	}
}
