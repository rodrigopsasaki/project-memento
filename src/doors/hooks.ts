// Claude Code hooks. Each payload goes to intake verbatim first. A hook never calls a model and never fails the
// session: an error is written to intake and the hook exits 0 with nothing to say.
//
// SessionStart prints the brief. Stop is the pause where the debrief happens: at most once per session, and only
// after a material change, it asks the agent to offer at most three declarations (plan 6.2). SessionEnd cannot
// ask anything (its output reaches nobody), so it only leaves a marker for offers that got no answer.
import { z } from "zod";
import { fold, type State } from "../core/fold.js";
import { stands } from "../core/held.js";
import type { Envelope, IntakeBody, IntakeLine } from "../core/intake.js";
import { DeclareArgs } from "../core/journal.js";
import type { Folder } from "../folder/paths.js";
import { append, readLog } from "../intake/log.js";
import type { Skeleton, StructureChange } from "../skeleton/enola.js";
import { scopeCovers } from "./store.js";

export const MAX_OFFERS = 3;

export type HookEvent = "session-start" | "stop" | "session-end" | "user-prompt-submit";

export interface HookDeps {
	readonly folder: Folder;
	readonly envelope: () => Envelope;
	/** Enola, if it can be reached. Its absence is said in the brief, never an error. */
	readonly skeleton: () => Skeleton | undefined;
	/** Files changed in the working tree, as `git status --porcelain` prints them. */
	readonly walks?: () => State["navigation"]["trails"]["walks"];
	readonly changedFiles: () => string;
}

const StopPayload = z.looseObject({ stop_hook_active: z.boolean().optional() });

const DebriefBody = z.strictObject({ keys: z.array(z.string()) });

export function runHook(event: HookEvent, payload: string, deps: HookDeps): string {
	const write = (body: IntakeBody) => append(deps.folder.log, deps.envelope(), body);
	try {
		write({ kind: "hook", hook: event, payload });
	} catch {
		return "";
	}
	try {
		switch (event) {
			case "session-start":
				return sessionStart(deps, write);
			case "stop":
				return stop(payload, deps, write);
			case "session-end":
				return sessionEnd(deps, write);
			case "user-prompt-submit":
				return "";
		}
	} catch (error) {
		try {
			write({
				kind: "output",
				to: "hook:error",
				body: error instanceof Error ? error.message : String(error),
			});
		} catch {
			// Nothing more can be done without breaking the session.
		}
		return "";
	}
}

type Write = (body: IntakeBody) => void;

/** The records of the current session: everything since the last session-start hook. */
function currentSession(lines: readonly IntakeLine[]): IntakeLine[] {
	const starts = lines.flatMap((l, i) =>
		"body" in l && l.body.kind === "hook" && l.body.hook === "session-start" ? [i] : [],
	);
	const last = starts.at(-1);
	return last === undefined ? [...lines] : lines.slice(last);
}

/** The session before the current one. */
function previousSession(lines: readonly IntakeLine[]): IntakeLine[] {
	const starts = lines.flatMap((l, i) =>
		"body" in l && l.body.kind === "hook" && l.body.hook === "session-start" ? [i] : [],
	);
	const last = starts.at(-1);
	const before = starts.at(-2);
	if (last === undefined || before === undefined) return [];
	return lines.slice(before, last);
}

function outputsTo(lines: readonly IntakeLine[], to: string): string[] {
	return lines.flatMap((l) =>
		"body" in l && l.body.kind === "output" && l.body.to === to ? [l.body.body] : [],
	);
}

function offeredKeys(lines: readonly IntakeLine[]): string[] {
	return outputsTo(lines, "hook:debrief").flatMap((body) => {
		const parsed = DebriefBody.safeParse(safeJson(body));
		return parsed.success ? parsed.data.keys : [];
	});
}

function answeredKeys(lines: readonly IntakeLine[]): Set<string> {
	const keys = new Set<string>();
	for (const l of lines) {
		if (!("body" in l) || l.body.kind !== "tool-call" || l.body.tool !== "declare") continue;
		const args = DeclareArgs.safeParse(safeJson(l.body.args));
		if (args.success && args.data.offer !== undefined) keys.add(args.data.offer.key);
	}
	return keys;
}

function safeJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

function sessionStart(deps: HookDeps, write: Write): string {
	const skeleton = deps.skeleton();
	let skeletonLine = "Enola is not reachable, so structure changes will not be checked this session.";
	if (skeleton !== undefined) {
		try {
			skeleton.version();
			skeleton.pin();
			skeletonLine =
				"Enola pinned the structure as it is now; changes will be checked at the end of each turn.";
		} catch (error) {
			skeletonLine = `Enola could not pin the structure: ${error instanceof Error ? error.message : String(error)}`;
		}
	}
	write({ kind: "hook", hook: "git-status", payload: deps.changedFiles() });
	const lines = readLog(deps.folder.log).lines;
	const brief = composeBrief(
		fold(lines),
		outputsTo(previousSession(lines), "hook:marker"),
		skeletonLine,
		deps.walks?.(),
	);
	write({ kind: "output", to: "hook:brief", body: brief });
	return brief;
}

export function composeBrief(
	state: State,
	markers: readonly string[],
	skeletonLine: string,
	walks = state.navigation.trails.walks,
): string {
	const standing = state.held.items.filter(stands);
	const binding = standing.filter((item) => item.declaration.binding);
	const shown = standing.filter((item) => !item.declaration.binding);
	const lines = [
		"Memento brief.",
		`Held here: ${binding.length} binding decision(s) and ${shown.length} reading(s) that are shown but do not bind.`,
	];
	for (const item of binding) lines.push(`- ${item.declaration.id}: ${item.declaration.body.statement}`);
	if (shown.length > 0)
		lines.push(`Readings, not the owner's word: ${shown.map((i) => i.declaration.id).join(", ")}.`);
	if (markers.length > 0) {
		lines.push("Left from the last session, offered and not answered:");
		for (const marker of markers) lines.push(`- ${marker}`);
	}
	const latest = walks.at(-1);
	if (latest)
		lines.push(
			`Last walk started: ${latest.id} — ${latest.question}. Use recall_walk to resume or find another investigation.`,
		);
	else lines.push("Use start_walk when an investigation opens a question worth tracing.");
	lines.push(skeletonLine);
	lines.push(
		"Call `where` before you start work in a place. Offer a declaration only at a pause, when the debrief asks.",
	);
	return lines.join("\n");
}

type EdgeLike = { readonly source: string; readonly kind: string; readonly target: string };

/** The module a symbol, file or dependency name lives in: its first two path segments. */
function moduleOf(name: string): string {
	return (name.split(/ -> |\./)[0] ?? name).split("/").slice(0, 2).join("/");
}

/**
 * Material structure (plan 6.2): a relation between two different modules. A symbol declared in its own
 * module, or a call that stays inside one, is ordinary work and is not offered.
 */
function crossesModules(edge: EdgeLike): boolean {
	return edge.kind !== "declares" && moduleOf(edge.source) !== moduleOf(edge.target);
}

/** One change between two modules, however many edges it took: an import, the names it brings, the calls. */
function modulePairs(edges: readonly EdgeLike[]): string[][] {
	const pairs = new Map<string, string[]>();
	for (const edge of edges.filter(crossesModules)) {
		const pair = [moduleOf(edge.source), moduleOf(edge.target)];
		pairs.set(pair.join("\u0000"), pair);
	}
	return [...pairs.values()];
}

/** The paths in a status listing: porcelain lines, each optionally followed by a tab and a modification time. */
function statusPaths(changedFiles: string): string[] {
	return changedFiles
		.split("\n")
		.map((line) => (line.slice(3).split("\t")[0] ?? "").trim())
		.filter((path) => path !== "" && !path.startsWith(".memento/") && !path.startsWith(".enola/"));
}

/** What changed this turn that could deserve a declaration, as stable keys. */
export function changeKeys(
	change: StructureChange | undefined,
	changedFiles: string,
	state: State,
): string[] {
	const keys: string[] = [];
	for (const [from, to] of modulePairs(change?.added ?? [])) keys.push(`${from} now uses ${to}`);
	for (const [from, to] of modulePairs(change?.removed ?? [])) keys.push(`${from} uses less of ${to}`);
	const files = statusPaths(changedFiles);
	for (const item of state.held.items.filter(stands)) {
		const scope = item.declaration.scope;
		if (scope.kind !== "node") continue;
		const touched = files.filter((file) => scopeCovers(scope, file));
		if (touched.length > 0) keys.push(`touched ${item.declaration.id} at ${touched.join(", ")}`);
	}
	return keys;
}

function stop(payload: string, deps: HookDeps, write: Write): string {
	const parsed = StopPayload.safeParse(safeJson(payload));
	if (parsed.success && parsed.data.stop_hook_active === true) return "";
	const lines = readLog(deps.folder.log).lines;
	const session = currentSession(lines);
	// Nothing on disk moved since the last look: nothing new to offer, and Enola's check is skipped. On a large
	// repository that check takes seconds, and Stop runs after every turn.
	const status = deps.changedFiles();
	const lastStatus = session
		.flatMap((l) =>
			"body" in l && l.body.kind === "hook" && l.body.hook === "git-status" ? [l.body.payload] : [],
		)
		.at(-1);
	if (lastStatus === status) return "";
	write({ kind: "hook", hook: "git-status", payload: status });
	const state = fold(lines);
	const skeleton = deps.skeleton();
	let change: StructureChange | undefined;
	if (skeleton !== undefined) {
		try {
			change = skeleton.changeCheck();
		} catch (error) {
			// Without the check the debrief still sees touched files; the reason is kept for whoever looks.
			write({
				kind: "output",
				to: "hook:error",
				body: error instanceof Error ? error.message : String(error),
			});
			change = undefined;
		}
	}
	const declined = new Set(state.declines.map((d) => d.key));
	const offeredEver = new Set(offeredKeys(lines));
	const fresh = changeKeys(change, status, state).filter(
		(key) => !declined.has(key) && !offeredEver.has(key),
	);
	if (fresh.length === 0) return "";
	if (outputsTo(session, "hook:debrief").length > 0) {
		const marked = outputsTo(session, "hook:marker").join("\n");
		const unmarked = fresh.filter((key) => !marked.includes(key));
		if (unmarked.length > 0) {
			write({
				kind: "output",
				to: "hook:marker",
				body: `changed after this session's debrief: ${unmarked.join("; ")}`,
			});
		}
		return "";
	}
	const keys = fresh.slice(0, MAX_OFFERS);
	write({ kind: "output", to: "hook:debrief", body: JSON.stringify({ keys }) });
	const reason = [
		"Memento debrief, once this session. These changes may deserve a declaration:",
		...keys.map((key, i) => `${i + 1}. ${key}`),
		"For each, offer the owner a decision only if all four hold: it fills a gap or touches something held where you worked (call `where`);",
		"it is material (changes structure, contradicts something held, is costly to reverse, or binds later work); it is not a repeat;",
		"and the owner is at a pause. Draft it in the owner's words and ask once. Then call `declare` with offer.key set to the line's text",
		'and offer.answer "yes", "edit" or "no". A "no" is kept and never offered again. If none qualifies, say so in one line and stop.',
	].join("\n");
	return JSON.stringify({ decision: "block", reason });
}

function sessionEnd(deps: HookDeps, write: Write): string {
	const session = currentSession(readLog(deps.folder.log).lines);
	const answered = answeredKeys(session);
	const unanswered = offeredKeys(session).filter((key) => !answered.has(key));
	if (unanswered.length > 0)
		write({ kind: "output", to: "hook:marker", body: `offered, no answer: ${unanswered.join("; ")}` });
	return "";
}
