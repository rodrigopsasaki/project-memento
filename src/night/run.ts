// The night's driver. It plans from what intake holds, asks the model, writes each prompt and raw answer to intake,
// folds again, and goes on until the morning is ready. All of the thinking about what to ask is in src/core.
import { canonicalJson } from "../core/canonical.js";
import { fold, type State } from "../core/fold.js";
import type { Envelope, IntakeLine } from "../core/intake.js";
import { foldJournal } from "../core/journal.js";
import {
	DEFAULT_NIGHT,
	type Night,
	type NightInputs,
	type NightParams,
	pending,
	pendingCheck,
	type Request,
} from "../core/night.js";
import { append, readLog } from "../intake/log.js";
import type { ModelAdapter } from "./model.js";

export interface NightDeps {
	readonly log: string;
	readonly envelope: () => Envelope;
	readonly adapter: ModelAdapter;
	/** How many model calls run at once. */
	readonly concurrency?: number;
	readonly say?: (line: string) => void;
}

export type SleepResult =
	| { readonly kind: "nothing-new" }
	| { readonly kind: "waiting"; readonly night: string; readonly waiting: number }
	| { readonly kind: "failed"; readonly night: string; readonly because: string }
	| { readonly kind: "morning"; readonly night: string; readonly state: State };

function inputsOf(lines: readonly IntakeLine[]): NightInputs {
	const journal = foldJournal(lines);
	return {
		commits: journal.commits,
		models: journal.models,
		nights: journal.nights,
		answers: journal.nightAnswers,
	};
}

function current(log: string): { lines: readonly IntakeLine[]; state: State; inputs: NightInputs } {
	const lines = readLog(log).lines;
	return { lines, state: fold(lines), inputs: inputsOf(lines) };
}

async function askAll(
	requests: readonly Request[],
	deps: NightDeps,
): Promise<{ answered: number; waiting: number; failed: string | null }> {
	const limit = Math.max(1, deps.concurrency ?? 4);
	const replies: (Awaited<ReturnType<ModelAdapter["ask"]>> | Error)[] = new Array(requests.length);
	let next = 0;
	const worker = async () => {
		while (next < requests.length) {
			const i = next++;
			const request = requests[i];
			if (request === undefined) continue;
			deps.say?.(`asking ${request.stage} ${request.key}`);
			try {
				replies[i] = await deps.adapter.ask(request);
			} catch (error) {
				replies[i] = error instanceof Error ? error : new Error(String(error));
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, requests.length) }, worker));
	let answered = 0;
	let waiting = 0;
	let failed: string | null = null;
	// Written in the order they were planned, whatever order they came back in, so a replay reads the same intake.
	requests.forEach((request, i) => {
		const reply = replies[i];
		if (reply instanceof Error) {
			failed = reply.message;
			return;
		}
		if (reply === undefined) {
			waiting++;
			return;
		}
		append(deps.log, deps.envelope(), {
			kind: "model",
			night: request.night,
			stage: request.stage,
			key: request.key,
			about: request.about,
			adapter: deps.adapter.name,
			model: deps.adapter.model,
			prompt: request.prompt,
			exit: reply.exit,
			response: reply.response,
			stderr: reply.stderr,
		});
		if (reply.exit === 0) answered++;
		else
			failed = `the model call for ${request.stage} ${request.key} exited ${reply.exit}: ${reply.stderr.trim().slice(0, 300) || reply.response.trim().slice(0, 300)}`;
	});
	return { answered, waiting, failed };
}

function openNight(state: State): Night | undefined {
	return state.night.nights.find((n) => !n.ended);
}

/** Run a night: start one if none is open and there is something new, then ask until the morning is ready. */
export async function sleep(deps: NightDeps, params: Partial<NightParams> = {}): Promise<SleepResult> {
	let now = current(deps.log);
	let night = openNight(now.state);
	if (night === undefined) {
		const settings: NightParams = { ...DEFAULT_NIGHT, model: deps.adapter.model, ...params };
		append(deps.log, deps.envelope(), { kind: "night", phase: "start", params: canonicalJson(settings) });
		now = current(deps.log);
		night = openNight(now.state);
		if (night === undefined)
			return { kind: "failed", night: "", because: "the night's settings were refused" };
		if (night.commits.length === 0) {
			append(deps.log, deps.envelope(), { kind: "night", phase: "end", night: night.id });
			return { kind: "nothing-new" };
		}
		deps.say?.(`${night.id}: ${night.commits.length} commits in ${night.windows.length} windows`);
	}
	for (;;) {
		const requests = pending(now.state.night, night, now.inputs);
		if (requests.length === 0) {
			append(deps.log, deps.envelope(), { kind: "night", phase: "end", night: night.id });
			return { kind: "morning", night: night.id, state: current(deps.log).state };
		}
		const result = await askAll(requests, deps);
		if (result.failed !== null) return { kind: "failed", night: night.id, because: result.failed };
		if (result.waiting > 0) return { kind: "waiting", night: night.id, waiting: result.waiting };
		now = current(deps.log);
		const again = now.state.night.nights.find((n) => n.id === night?.id);
		if (again !== undefined) night = again;
	}
}

export type CheckRun =
	| { readonly kind: "no-night" }
	| { readonly kind: "waiting"; readonly night: string; readonly waiting: number }
	| { readonly kind: "failed"; readonly night: string; readonly because: string }
	| { readonly kind: "checked"; readonly night: string; readonly state: State };

/** Check what the last finished night proposed against the commits made after its span. */
export async function check(deps: NightDeps, nightId?: string): Promise<CheckRun> {
	let now = current(deps.log);
	const night = [...now.state.night.nights]
		.reverse()
		.find((n) => n.ended && n.commits.length > 0 && (nightId === undefined || n.id === nightId));
	if (night === undefined) return { kind: "no-night" };
	for (;;) {
		const requests = pendingCheck(now.state.night, night, now.inputs);
		if (requests.length === 0) return { kind: "checked", night: night.id, state: now.state };
		const result = await askAll(requests, deps);
		if (result.failed !== null) return { kind: "failed", night: night.id, because: result.failed };
		if (result.waiting > 0) return { kind: "waiting", night: night.id, waiting: result.waiting };
		now = current(deps.log);
	}
}
