// Intake to journal: episodes and events, plus the inputs the held fold and the navigation fold each read.
// Time comes only from clock records in intake; there is no clock here.
import { z } from "zod";
import { type Commit, parseCommit } from "./history.js";
import { type IntakeLine, type IntakeRecord, isRemoved } from "./intake.js";
import { Anchor, type Episode, type Event, Leg, Move, OutcomeResult, Scope, Source } from "./records.js";

/** What a declare call carries. Only the owner's word or an agent's reading arrive this way. */
export const DeclareArgs = z.strictObject({
	statement: z.string().min(1),
	words: z.string().min(1),
	move: Move,
	touches: z.array(z.string().min(1)).default([]),
	reason: z.string().default(""),
	scope: Scope.default({ kind: "everywhere" }),
	anchors: z.array(Anchor).default([]),
	justifications: z.array(z.array(Leg).min(1)).default([]),
	retireWhen: z.string().nullable().default(null),
	declaredBy: z.discriminatedUnion("kind", [Source.options[0], Source.options[2]]),
	/** When this answers an offer the debrief made: its key, and what the owner said. "no" is kept as a decline. */
	offer: z.strictObject({ key: z.string().min(1), answer: z.enum(["yes", "edit", "no"]) }).optional(),
});

/** An offer the owner turned down. It is never offered again. */
export type Decline = Readonly<{ intake: number; key: string; episode: string | null }>;

export const OutcomeArgs = z.strictObject({
	declaration: z.string().min(1),
	result: OutcomeResult,
	note: z.string().default(""),
	stoodOn: z.array(z.string().min(1)).default([]),
});

export type DeclarationInput = Readonly<{
	id: string;
	intake: number;
	event: string;
	when: string | null;
	episode: string | null;
	args: z.infer<typeof DeclareArgs> | FileDeclarationArgs;
}>;

/** A declaration read from a landed file. Filled by the file door. */
export type FileDeclarationArgs = Readonly<{
	statement: string;
	words: string;
	move: z.infer<typeof Move>;
	touches: readonly string[];
	reason: string;
	scope: z.infer<typeof Scope>;
	anchors: readonly z.infer<typeof Anchor>[];
	justifications: readonly (readonly z.infer<typeof Leg>[])[];
	retireWhen: string | null;
	declaredBy: z.infer<typeof Source>;
	binding: boolean;
	key: string;
}>;

export type OutcomeInput = Readonly<{
	id: string;
	intake: number;
	episode: string | null;
	args: z.infer<typeof OutcomeArgs>;
}>;

export type NavigationInput = Readonly<{ intake: number; tool: string; args: string }>;

export type Rejection = Readonly<{ intake: number; because: string }>;

/** A commit read from a history import: where it sits in intake, and its journal event. */
export type CommitInput = Readonly<{ intake: number; event: string; repository: string; commit: Commit }>;

/** One model call the night made, as intake kept it. */
export type ModelInput = Readonly<{ intake: number; body: IntakeRecord["body"] & { kind: "model" } }>;

/** A night's start or end, as intake kept it. */
export type NightInput = Readonly<{ intake: number; body: IntakeRecord["body"] & { kind: "night" } }>;

/** The owner's answer to a night question. */
export type NightAnswerInput = Readonly<{ intake: number; event: string; proposal: string; answer: string }>;

/** The offer key an owner's answer to a night question carries. */
export const NIGHT_OFFER = "night:";

export interface Journal {
	readonly episodes: readonly Episode[];
	readonly events: readonly Event[];
	readonly declarations: readonly DeclarationInput[];
	readonly outcomes: readonly OutcomeInput[];
	readonly navigation: readonly NavigationInput[];
	readonly declines: readonly Decline[];
	readonly rejected: readonly Rejection[];
	readonly removed: number;
	readonly commits: readonly CommitInput[];
	readonly models: readonly ModelInput[];
	readonly nights: readonly NightInput[];
	readonly nightAnswers: readonly NightAnswerInput[];
}

/** Reads landed files into declarations. Pure; supplied by the file door so the journal stays small. */
export type FileReader = (
	record: IntakeRecord & { body: { kind: "file" } },
) => readonly FileDeclarationArgs[];

const SessionPayload = z.looseObject({
	repository: z.string().optional(),
	branch: z.string().optional(),
	directory: z.string().optional(),
	cwd: z.string().optional(),
	owner: z.string().optional(),
	agent: z.string().optional(),
	model: z.string().optional(),
});

const NAVIGATION_TOOLS = new Set(["where", "follow", "start_walk", "climb", "walk_note", "connect_steps"]);

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

function isFileRecord(record: IntakeRecord): record is IntakeRecord & { body: { kind: "file" } } {
	return record.body.kind === "file";
}

export function foldJournal(lines: readonly IntakeLine[], readFile: FileReader = () => []): Journal {
	const episodes: Episode[] = [];
	const events: Event[] = [];
	const declarations: DeclarationInput[] = [];
	const outcomes: OutcomeInput[] = [];
	const navigation: NavigationInput[] = [];
	const declines: Decline[] = [];
	const rejected: Rejection[] = [];
	const commits: CommitInput[] = [];
	const seenCommits = new Set<string>();
	const models: ModelInput[] = [];
	const nights: NightInput[] = [];
	const nightAnswers: NightAnswerInput[] = [];
	let removed = 0;
	let now: string | null = null;
	let open: Episode | null = null;

	const event = (record: IntakeRecord, kind: Event["kind"], actor: Event["actor"], body: string): Event => {
		const made: Event = {
			id: `ev-${record.seq}`,
			intake: record.seq,
			episode: open?.id ?? null,
			at: now,
			kind,
			actor,
			body,
			anchors: [],
		};
		events.push(made);
		return made;
	};

	for (const line of lines) {
		if (isRemoved(line)) {
			removed++;
			continue;
		}
		const record = line;
		const body = record.body;
		switch (body.kind) {
			case "clock":
				now = body.iso;
				break;
			case "seed":
				event(record, "saw", "memento", `seed ${body.seed}`);
				break;
			case "hook": {
				if (body.hook === "session-start") {
					const payload = SessionPayload.safeParse(parseJson(body.payload));
					const p = payload.success ? payload.data : {};
					if (open !== null) episodes.push({ ...open, end: null });
					open = {
						id: `ep-${record.seq}`,
						start: now,
						end: null,
						place: {
							repository: p.repository ?? "",
							branch: p.branch ?? "",
							directory: p.directory ?? p.cwd ?? "",
						},
						participants: { owner: p.owner ?? "", agent: p.agent ?? "", model: record.envelope.model },
					};
					event(record, "saw", "hook", body.payload);
				} else if (body.hook === "session-end") {
					event(record, "saw", "hook", body.payload);
					if (open !== null) episodes.push({ ...open, end: now });
					open = null;
				} else {
					event(record, "saw", "hook", body.payload);
				}
				break;
			}
			case "tool-call": {
				const made = event(
					record,
					body.tool === "declare" ? "declared" : body.tool === "outcome" ? "outcome" : "did",
					"agent",
					body.args,
				);
				if (body.tool === "declare") {
					const args = DeclareArgs.safeParse(parseJson(body.args));
					if (!args.success) {
						rejected.push({ intake: record.seq, because: `declare: ${args.error.issues[0]?.message}` });
						break;
					}
					if (args.data.offer?.answer === "no") {
						declines.push({ intake: record.seq, key: args.data.offer.key, episode: made.episode });
						break;
					}
					declarations.push({
						id: `dec-${record.seq}`,
						intake: record.seq,
						event: made.id,
						when: now,
						episode: made.episode,
						args: args.data,
					});
				} else if (body.tool === "outcome") {
					const args = OutcomeArgs.safeParse(parseJson(body.args));
					if (!args.success) {
						rejected.push({ intake: record.seq, because: `outcome: ${args.error.issues[0]?.message}` });
						break;
					}
					outcomes.push({
						id: `out-${record.seq}`,
						intake: record.seq,
						episode: made.episode,
						args: args.data,
					});
				} else if (NAVIGATION_TOOLS.has(body.tool)) {
					navigation.push({ intake: record.seq, tool: body.tool, args: body.args });
				}
				break;
			}
			case "tool-output":
				if (body.tool === "climb")
					navigation.push({ intake: record.seq, tool: "climb-result", args: body.output });
				event(record, "saw", "memento", body.output);
				break;
			case "owner-answer": {
				const made = event(record, "answered", "owner", body.answer);
				if (body.offer.startsWith(NIGHT_OFFER)) {
					nightAnswers.push({
						intake: record.seq,
						event: made.id,
						proposal: body.offer.slice(NIGHT_OFFER.length),
						answer: body.answer,
					});
				}
				break;
			}
			case "commit": {
				const parsed = parseCommit(body.raw);
				if ("because" in parsed) {
					rejected.push({ intake: record.seq, because: `commit ${body.sha}: ${parsed.because}` });
					break;
				}
				const key = `${body.repository}@${body.sha}`;
				if (seenCommits.has(key) || parsed.commit.sha !== body.sha) break;
				seenCommits.add(key);
				const made = event(record, "did", "committer", parsed.commit.message.split("\n")[0] ?? "");
				commits.push({
					intake: record.seq,
					event: made.id,
					repository: body.repository,
					commit: parsed.commit,
				});
				break;
			}
			case "model":
				event(record, "ran", "sleep", `${body.stage} ${body.key}`);
				models.push({ intake: record.seq, body });
				break;
			case "night":
				event(record, "slept", "sleep", body.phase);
				nights.push({ intake: record.seq, body });
				break;
			case "enola":
				event(record, "ran", "memento", body.command);
				break;
			case "output":
				event(record, "did", "memento", body.body);
				break;
			case "file": {
				const made = event(record, "file-landed", "hook", body.path);
				if (!isFileRecord(record)) break;
				for (const args of readFile(record)) {
					declarations.push({
						id: `dec-${args.key}`,
						intake: record.seq,
						event: made.id,
						when: now,
						episode: made.episode,
						args,
					});
				}
				break;
			}
		}
	}
	if (open !== null) episodes.push(open);
	return {
		episodes,
		events,
		declarations,
		outcomes,
		navigation,
		declines,
		rejected,
		removed,
		commits,
		models,
		nights,
		nightAnswers,
	};
}
