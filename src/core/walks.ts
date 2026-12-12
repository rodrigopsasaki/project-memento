// Walks describe an agent's investigation. Only the navigation fold consumes them.
import { z } from "zod";
import type { ModelInput, NavigationInput } from "./journal.js";

import { Family } from "./records.js";

const words = z.string().trim().min(1);
const walkId = z.string().regex(/^walk-\d+$/);
const stepId = z.string().regex(/^step-\d+$/);
export const StartWalk = z.strictObject({ question: words });
export const Climb = z.strictObject({
	walk: walkId,
	from: stepId.optional(),
	repository: words.optional(),
	path: z.string().default(""),
	revision: z
		.string()
		.regex(/^(HEAD|[a-f0-9]{40}|[a-f0-9]{64})$/)
		.optional(),
	question: words,
	via: Family.optional(),
	term: words.optional(),
	view: z.enum(["source", "history", "commit", "search", "symbol"]).default("source"),
	offset: z.int().nonnegative().default(0),
});
export const Note = z.strictObject({
	walk: walkId,
	step: stepId.optional(),
	kind: z.enum(["observation", "hypothesis", "open-question", "dead-end", "portrait"]),
	text: words,
});
export const Connect = z.strictObject({ from: stepId, to: stepId, reason: words });
export const RecallWalk = z.strictObject({
	walk: walkId.optional(),
	step: stepId.optional(),
	query: words.optional(),
});
export const WalkTools = {
	start_walk: StartWalk,
	climb: Climb,
	walk_note: Note,
	connect_steps: Connect,
	recall_walk: RecallWalk,
};
export const Visit = z.strictObject({
	basis: z.enum(["commit", "working-tree"]).default("commit"),
	call: z.int().nonnegative(),
	repository: words,
	revision: z.string().regex(/^([a-f0-9]{40}|[a-f0-9]{64})$/),
	path: z.string(),
	evidence: z.string(),
	nextOffset: z.int().nonnegative().nullable(),
});
export type Visit = z.infer<typeof Visit>;
export interface Step extends z.infer<typeof Climb> {
	id: string;
	visit: Visit;
}
export interface Walk {
	id: string;
	question: string;
	steps: Step[];
	notes: (z.infer<typeof Note> & { id: string; voice: "agent-reading" })[];
}
const Hint = z.strictObject({ text: words, steps: z.array(stepId).min(2) });
export const Dream = z.strictObject({ hints: z.array(Hint).max(5) });
export type Hint = z.infer<typeof Hint>;
export interface Trails {
	walks: Walk[];
	connections: z.infer<typeof Connect>[];
	hints: Hint[];
}

export function decode(raw: string): unknown {
	try {
		return JSON.parse(raw);
	} catch {
		return undefined;
	}
}

export function supported(hint: Hint, walks: Walk[]): boolean {
	const owners = new Set<string>();
	for (const id of hint.steps) {
		const owner = walks.find((walk) => walk.steps.some((step) => step.id === id));
		if (!owner) return false;
		owners.add(owner.id);
	}
	return owners.size >= 2;
}

export function trailsOf(inputs: readonly NavigationInput[], models: readonly ModelInput[]): Trails {
	const walks: Walk[] = [];
	const connections: Trails["connections"] = [];
	const steps = new Map<string, Step>();
	const pending = new Map<number, z.infer<typeof Climb>>();
	for (const input of inputs) {
		const args = decode(input.args);
		switch (input.tool) {
			case "start_walk": {
				const result = StartWalk.safeParse(args);
				if (result.success)
					walks.push({ id: `walk-${input.intake}`, question: result.data.question, steps: [], notes: [] });
				break;
			}
			case "climb": {
				const result = Climb.safeParse(args);
				if (result.success) pending.set(input.intake, result.data);
				break;
			}
			case "climb-result": {
				const result = Visit.safeParse(args);
				if (!result.success) break;
				const move = pending.get(result.data.call);
				if (!move) break;
				const walk = walks.find((w) => w.id === move.walk);
				if (!walk || (move.from && steps.get(move.from)?.walk !== walk.id)) break;
				const step = { ...move, id: `step-${result.data.call}`, visit: result.data };
				walk.steps.push(step);
				steps.set(step.id, step);
				pending.delete(result.data.call);
				break;
			}
			case "walk_note": {
				const result = Note.safeParse(args);
				if (!result.success) break;
				const walk = walks.find((w) => w.id === result.data.walk);
				if (walk && (!result.data.step || steps.get(result.data.step)?.walk === walk.id))
					walk.notes.push({ ...result.data, id: `note-${input.intake}`, voice: "agent-reading" });
				break;
			}
			case "connect_steps": {
				const result = Connect.safeParse(args);
				if (
					result.success &&
					result.data.from !== result.data.to &&
					steps.has(result.data.from) &&
					steps.has(result.data.to) &&
					!connections.some(
						(edge) =>
							edge.from === result.data.from &&
							edge.to === result.data.to &&
							edge.reason === result.data.reason,
					)
				)
					connections.push(result.data);
				break;
			}
		}
	}
	const hints: Hint[] = [];
	for (const { body } of models) {
		if (body.stage !== "walks" || body.exit !== 0) continue;
		const allowed = z.array(stepId).safeParse(decode(body.about));
		const dream = Dream.safeParse(decode(body.response));
		if (
			allowed.success &&
			dream.success &&
			dream.data.hints.every(
				(hint) => hint.steps.every((id) => allowed.data.includes(id)) && supported(hint, walks),
			)
		) {
			for (const hint of dream.data.hints)
				if (
					!hints.some(
						(existing) => existing.text === hint.text && existing.steps.join() === hint.steps.join(),
					)
				)
					hints.push(hint);
		}
	}
	return { walks, connections, hints };
}
