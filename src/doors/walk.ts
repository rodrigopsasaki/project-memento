import type { IntakeBody } from "../core/intake.js";
import { Climb, Connect, Note, RecallWalk, StartWalk, type Step, type Trails } from "../core/walks.js";
import { visit } from "./climb.js";
import type { Answer } from "./store.js";

function result(data: unknown): Answer {
	return { ok: true, text: JSON.stringify(data, null, 2) };
}
function refuse(text: string): Answer {
	return { ok: false, text };
}

function summary(step: Step) {
	const { repository, revision, path } = step.visit;
	return {
		id: step.id,
		walk: step.walk,
		from: step.from,
		via: step.via,
		question: step.question,
		repository,
		revision,
		basis: step.visit.basis,
		path,
		view: step.view,
		term: step.term,
		offset: step.offset,
	};
}

export function walkDoor(
	tool: string,
	args: unknown,
	seq: number,
	root: string,
	trails: Trails,
	record: (body: IntakeBody) => void,
): Answer {
	const all = trails.walks.flatMap((walk) => walk.steps);
	switch (tool) {
		case "start_walk": {
			const parsed = StartWalk.parse(args);
			return result({ walk: `walk-${seq}`, question: parsed.question });
		}
		case "climb": {
			const move = Climb.parse(args);
			const walk = trails.walks.find((w) => w.id === move.walk);
			if (!walk) return refuse("Unknown walk. Use recall_walk to list walks.");
			const parent = walk.steps.find((step) => step.id === move.from);
			if (move.from && !parent) return refuse("The starting step must belong to this walk.");
			const found = visit(root, seq, move, record, parent);
			record({ kind: "tool-output", tool: "climb", output: JSON.stringify(found) });
			const crossings = all.filter(
				(step) =>
					found.path &&
					step.walk !== move.walk &&
					step.visit.repository === found.repository &&
					step.visit.revision === found.revision &&
					step.visit.path === found.path,
			);
			return result({ step: `step-${seq}`, ...found, crossings: crossings.map(summary) });
		}
		case "walk_note": {
			const note = Note.parse(args);
			const walk = trails.walks.find((w) => w.id === note.walk);
			if (!walk || (note.step && !walk.steps.some((s) => s.id === note.step)))
				return refuse("Name an existing walk and a step belonging to it.");
			return result({ note: `note-${seq}`, voice: "agent-reading", ...note });
		}
		case "connect_steps": {
			const edge = Connect.parse(args);
			if (edge.from === edge.to || ![edge.from, edge.to].every((id) => all.some((s) => s.id === id)))
				return refuse("Choose two distinct existing steps.");
			return result({ voice: "agent-reading", connection: edge });
		}
		case "recall_walk": {
			const search = RecallWalk.parse(args);
			const step = all.find((s) => s.id === search.step);
			if (search.step && (!step || (search.walk && step.walk !== search.walk)))
				return refuse("Unknown step for this walk.");
			const walkId = step?.walk ?? search.walk;
			if (walkId && !trails.walks.some((w) => w.id === walkId)) return refuse("Unknown walk.");
			const query = search.query?.toLowerCase();
			const matches = trails.walks.filter(
				(w) =>
					(!walkId || w.id === walkId) &&
					(!query ||
						JSON.stringify([w.question, w.notes, w.steps.map(summary)])
							.toLowerCase()
							.includes(query)),
			);
			const ids = new Set(matches.flatMap((w) => w.steps.map((s) => s.id)));
			return result({
				walks: matches.map((w) =>
					walkId
						? { ...w, steps: w.steps.map(summary) }
						: { id: w.id, question: w.question, steps: w.steps.length, notes: w.notes.length },
				),
				step,
				connections: trails.connections.filter((c) => ids.has(c.from) || ids.has(c.to)),
				hints: trails.hints.filter((h) => h.steps.some((id) => ids.has(id))),
			});
		}
		default:
			return refuse(`Unknown walk tool ${tool}.`);
	}
}
