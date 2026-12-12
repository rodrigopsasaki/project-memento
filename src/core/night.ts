// The night (plan section 8), pure. It plans what to ask a model and folds what came back, both from intake alone:
// the model's prompts and raw answers are intake records, so a night replays without calling a model again.
//
// What a night draws is a proposal. It binds nothing (invariant 5). A proposal that survives being asked again in
// other words may become one of at most five morning questions, and only the owner's answer turns it into a
// declaration, in the owner's words.
//
// Of the plan's stages, gather, missed moments, across sessions, re-test and morning are here. Check and fold
// (stamps and outcomes) and reconcile (against held declarations) have nothing to work on in a commit history and
// are not built yet.
import { z } from "zod";
import { type Commit, instant, quotes } from "./history.js";
import type {
	CommitInput,
	DeclarationInput,
	FileDeclarationArgs,
	ModelInput,
	NightAnswerInput,
	NightInput,
	Rejection,
} from "./journal.js";
import {
	acrossPrompt,
	type Claim,
	checkPrompt,
	type MomentLine,
	momentsPrompt,
	retestPrompt,
} from "./night-prompts.js";
import type { Scope } from "./records.js";

export const MAX_QUESTIONS = 5;
export const RETEST_BATCH = 8;
export const CHECK_BATCH = 4;
export const CHECK_COMMITS = 24;
const MIN_SHA = 7;

export const NightParams = z.strictObject({
	model: z.string().min(1),
	window: z.int().min(2).max(400),
	skipBots: z.boolean(),
	/** Only commits made at or before this moment are read. Lets a night digest an earlier span of history. */
	until: z.iso.datetime({ offset: true }).nullable(),
	repository: z.string().min(1).nullable(),
});
export type NightParams = z.infer<typeof NightParams>;

export const DEFAULT_NIGHT: NightParams = {
	model: "sonnet",
	window: 40,
	skipBots: true,
	until: null,
	repository: null,
};

export type Stage = "moments" | "across" | "retest-a" | "retest-b" | "check";
export type ProposalKind = "declaration" | "revision" | "lift" | "exception";
export type ProposalStatus = "open" | "survived" | "expired" | "asked" | "ratified" | "declined";

export interface Quote {
	readonly sha: string;
	readonly text: string;
}

export interface Draw {
	readonly stage: "retest-a" | "retest-b";
	readonly intake: number;
	readonly verdict: "affirms" | "denies" | "unclear";
	readonly quote: Quote | null;
}

export interface Proposal {
	readonly id: string;
	readonly night: string;
	readonly origin: "moments" | "across";
	readonly kind: ProposalKind;
	readonly statement: string;
	readonly why: string;
	readonly intake: number;
	/** The commits it rests on, full shas. */
	readonly legs: readonly string[];
	readonly quotes: readonly Quote[];
	readonly windows: readonly number[];
	readonly paths: readonly string[];
	readonly draws: readonly Draw[];
	readonly status: ProposalStatus;
	readonly answer: {
		readonly intake: number;
		readonly answer: "yes" | "edit" | "no";
		readonly words: string;
	} | null;
}

export interface Question {
	readonly id: string;
	readonly night: string;
	readonly proposal: string;
	readonly text: string;
}

export type CheckVerdict = "borne-out" | "contradicted" | "silent";

export interface CheckResult {
	readonly proposal: string;
	readonly verdict: CheckVerdict;
	readonly quote: Quote | null;
	/** How many later commits were put to the model. Zero means none touched the same files. */
	readonly later: number;
	readonly intake: number | null;
	readonly unquoted: boolean;
}

export interface Night {
	readonly id: string;
	readonly intake: number;
	readonly params: NightParams;
	readonly repository: string;
	readonly commits: readonly string[];
	readonly windows: readonly (readonly string[])[];
	readonly spanEnd: string | null;
	readonly ended: boolean;
}

export interface NightState {
	readonly nights: readonly Night[];
	readonly proposals: readonly Proposal[];
	readonly questions: readonly Question[];
	readonly checks: readonly CheckResult[];
	readonly rejected: readonly Rejection[];
}

export interface NightInputs {
	readonly commits: readonly CommitInput[];
	readonly models: readonly ModelInput[];
	readonly nights: readonly NightInput[];
	readonly answers: readonly NightAnswerInput[];
}

/** One question the night means to put to a model. */
export interface Request {
	readonly night: string;
	readonly stage: Stage | "walks";
	readonly key: string;
	readonly about: string;
	readonly prompt: string;
}

const About = z.looseObject({
	shas: z.array(z.string()).optional(),
	proposals: z.array(z.string()).optional(),
	later: z.record(z.string(), z.array(z.string())).optional(),
});

const RawQuote = z.looseObject({ sha: z.string(), text: z.string() });
const RawProposal = z.looseObject({
	statement: z.string().min(1),
	kind: z.string().optional(),
	why: z.string().optional(),
	legs: z.array(z.string()),
	quotes: z.array(RawQuote),
});
const ProposalsAnswer = z.looseObject({ proposals: z.array(z.unknown()) });
const RawVerdict = z.looseObject({
	id: z.string(),
	verdict: z.string(),
	quote: RawQuote.nullable().optional(),
});
const VerdictsAnswer = z.looseObject({ answers: z.array(z.unknown()) });

export const NightAnswer = z.strictObject({
	answer: z.enum(["yes", "edit", "no"]),
	words: z.string(),
	owner: z.string().min(1),
});

/** The JSON a model answered with. Models sometimes wrap it in a fence or a sentence; the outermost braces win. */
export function jsonIn(text: string): unknown {
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	if (start === -1 || end <= start) return undefined;
	try {
		return JSON.parse(text.slice(start, end + 1));
	} catch {
		return undefined;
	}
}

export function isBot(commit: Commit): boolean {
	return /\[bot\]$/i.test(commit.author) || /\[bot\]$/i.test(commit.committer);
}

function resolve(prefix: string, allowed: readonly string[]): string | undefined {
	const p = prefix.trim().toLowerCase();
	if (p.length < MIN_SHA || !/^[0-9a-f]+$/.test(p)) return undefined;
	const found = allowed.filter((sha) => sha.startsWith(p));
	return found.length === 1 ? found[0] : undefined;
}

function kindOf(text: string | undefined): ProposalKind {
	return text === "revision" || text === "lift" || text === "exception" ? text : "declaration";
}

function commonDirectory(paths: readonly string[]): string {
	const first = paths[0];
	if (first === undefined) return "";
	let parts = first.split("/").slice(0, -1);
	for (const path of paths.slice(1)) {
		const other = path.split("/").slice(0, -1);
		let i = 0;
		while (i < parts.length && i < other.length && parts[i] === other[i]) i++;
		parts = parts.slice(0, i);
	}
	return parts.join("/");
}

export function scopeOf(proposal: Proposal): Scope {
	const dir = commonDirectory(proposal.paths);
	return dir === "" ? { kind: "everywhere" } : { kind: "node", anchor: { kind: "path", path: dir } };
}

interface Index {
	readonly bySha: ReadonlyMap<string, CommitInput>;
}

function commitOf(index: Index, sha: string): Commit | undefined {
	return index.bySha.get(sha)?.commit;
}

/** Fold everything the night parts of intake hold into nights, proposals, questions and checks. */
export function foldNight(input: NightInputs): NightState {
	const bySha = new Map<string, CommitInput>();
	for (const c of input.commits) if (!bySha.has(c.commit.sha)) bySha.set(c.commit.sha, c);
	const index: Index = { bySha };
	const rejected: Rejection[] = [];
	const nights = nightsOf(input, rejected);
	const answered = firstAnswers(input.models);

	const proposals: Proposal[] = [];
	const questions: Question[] = [];
	const checks: CheckResult[] = [];
	for (const night of nights) {
		const own: Proposal[] = [];
		const windowOf = new Map<string, number>();
		night.windows.forEach((shas, w) => {
			for (const sha of shas) windowOf.set(sha, w);
		});
		const recordsOf = (stage: Stage) =>
			[...answered.values()].filter((m) => m.body.night === night.id && m.body.stage === stage);
		for (const stage of ["moments", "across"] as const) {
			for (const record of recordsOf(stage)) {
				own.push(...proposalsFrom(record, night, stage, windowOf, index, rejected));
			}
		}
		const draws = new Map<string, Draw[]>();
		for (const stage of ["retest-a", "retest-b"] as const) {
			for (const record of recordsOf(stage)) {
				for (const [id, draw] of drawsFrom(record, stage, own, index)) {
					draws.set(id, [...(draws.get(id) ?? []), draw]);
				}
			}
		}
		const tested = own.map((p) => withDraws(p, draws.get(p.id) ?? []));
		const morningReady = retestComplete(night, tested, answered);
		const asked = morningReady ? morning(tested) : new Set<string>();
		const withAnswers = tested.map((p) => {
			if (!asked.has(p.id)) return p;
			const answer = answerFor(p.id, input.answers, rejected);
			if (answer === null) return { ...p, status: "asked" as const };
			return { ...p, status: answer.answer === "no" ? ("declined" as const) : ("ratified" as const), answer };
		});
		for (const id of asked) {
			const p = withAnswers.find((candidate) => candidate.id === id);
			if (p !== undefined)
				questions.push({ id: `q-${p.id}`, night: night.id, proposal: p.id, text: questionText(p) });
		}
		proposals.push(...withAnswers);
		checks.push(...checksFrom(night, withAnswers, answered, index));
	}
	for (const a of input.answers) {
		if (!proposals.some((p) => p.id === a.proposal && p.answer?.intake === a.intake)) {
			if (!rejected.some((r) => r.intake === a.intake))
				rejected.push({ intake: a.intake, because: `${a.proposal} was not asked, or was already answered` });
		}
	}
	return { nights, proposals, questions, checks, rejected };
}

function nightsOf(input: NightInputs, rejected: Rejection[]): Night[] {
	const nights: Night[] = [];
	const covered = new Set<string>();
	for (const record of input.nights) {
		const body = record.body;
		if (body.phase === "end") {
			const i = nights.findIndex((n) => n.id === body.night);
			const found = nights[i];
			if (found !== undefined) nights[i] = { ...found, ended: true };
			continue;
		}
		const params = NightParams.safeParse(jsonIn(body.params));
		if (!params.success) {
			rejected.push({ intake: record.intake, because: `night settings: ${params.error.issues[0]?.message}` });
			continue;
		}
		const p = params.data;
		const chosen = input.commits.filter(
			(c) =>
				c.intake < record.intake &&
				!covered.has(c.commit.sha) &&
				(p.repository === null || c.repository === p.repository) &&
				(p.until === null || instant(c.commit.committedAt) <= instant(p.until)) &&
				!(p.skipBots && isBot(c.commit)),
		);
		const shas = chosen.map((c) => c.commit.sha);
		for (const sha of shas) covered.add(sha);
		const windows: string[][] = [];
		for (let i = 0; i < shas.length; i += p.window) windows.push(shas.slice(i, i + p.window));
		const ends = chosen.map((c) => c.commit.committedAt).sort((a, b) => instant(a) - instant(b));
		nights.push({
			id: `night-${record.intake}`,
			intake: record.intake,
			params: p,
			repository: p.repository ?? chosen[0]?.repository ?? "",
			commits: shas,
			windows,
			spanEnd: p.until ?? ends.at(-1) ?? null,
			ended: false,
		});
	}
	return nights;
}

function keyOf(night: string, stage: string, key: string): string {
	return `${night}|${stage}|${key}`;
}

/** The first answer that came back whole for each question. A failed call is kept in intake and asked again. */
function firstAnswers(models: readonly ModelInput[]): Map<string, ModelInput> {
	const answered = new Map<string, ModelInput>();
	for (const m of models) {
		if (m.body.exit !== 0) continue;
		const k = keyOf(m.body.night, m.body.stage, m.body.key);
		if (!answered.has(k)) answered.set(k, m);
	}
	return answered;
}

function proposalsFrom(
	record: ModelInput,
	night: Night,
	stage: "moments" | "across",
	windowOf: ReadonlyMap<string, number>,
	index: Index,
	rejected: Rejection[],
): Proposal[] {
	const about = About.safeParse(jsonIn(record.body.about));
	const allowed = stage === "moments" && about.success ? (about.data.shas ?? []) : night.commits;
	const answer = ProposalsAnswer.safeParse(jsonIn(record.body.response));
	if (!answer.success) {
		rejected.push({
			intake: record.intake,
			because: `${stage} ${record.body.key}: the answer is not the JSON asked for`,
		});
		return [];
	}
	const made: Proposal[] = [];
	answer.data.proposals.forEach((raw, i) => {
		const id = `np-${record.intake}-${i}`;
		const p = RawProposal.safeParse(raw);
		if (!p.success) {
			rejected.push({ intake: record.intake, because: `${id}: ${p.error.issues[0]?.message}` });
			return;
		}
		const built = validate(id, p.data, night, stage, allowed, windowOf, index, record.intake);
		if ("because" in built) rejected.push({ intake: record.intake, because: `${id}: ${built.because}` });
		else made.push(built);
	});
	return made;
}

function validate(
	id: string,
	raw: z.infer<typeof RawProposal>,
	night: Night,
	origin: "moments" | "across",
	allowed: readonly string[],
	windowOf: ReadonlyMap<string, number>,
	index: Index,
	intake: number,
): Proposal | { because: string } {
	const legs: string[] = [];
	for (const leg of raw.legs) {
		const sha = resolve(leg, allowed);
		if (sha === undefined) return { because: `its leg ${leg} is not a commit it was shown` };
		if (!legs.includes(sha)) legs.push(sha);
	}
	if (legs.length === 0) return { because: "it rests on no commit" };
	if (raw.quotes.length === 0) return { because: "it quotes nothing" };
	const checked: Quote[] = [];
	for (const q of raw.quotes) {
		const sha = resolve(q.sha, legs);
		const commit = sha === undefined ? undefined : commitOf(index, sha);
		if (sha === undefined || commit === undefined)
			return { because: `its quote names ${q.sha}, which is not one of its legs` };
		if (!quotes(commit.message, q.text))
			return { because: `its quote "${q.text.slice(0, 60)}" is not in ${q.sha}` };
		checked.push({ sha, text: q.text });
	}
	const windows = [...new Set(legs.map((sha) => windowOf.get(sha) ?? -1))].sort((a, b) => a - b);
	if (origin === "across" && windows.length < 2)
		return { because: "it rests on one window only, which a single window already shows" };
	const paths = [
		...new Set(legs.flatMap((sha) => commitOf(index, sha)?.files.map((f) => f.path) ?? [])),
	].sort();
	return {
		id,
		night: night.id,
		origin,
		kind: kindOf(raw.kind),
		statement: raw.statement.trim(),
		why: (raw.why ?? "").trim(),
		intake,
		legs,
		quotes: checked,
		windows,
		paths,
		draws: [],
		status: "open",
		answer: null,
	};
}

function drawsFrom(
	record: ModelInput,
	stage: "retest-a" | "retest-b",
	own: readonly Proposal[],
	index: Index,
): [string, Draw][] {
	const about = About.safeParse(jsonIn(record.body.about));
	const asked = about.success ? (about.data.proposals ?? []) : [];
	const answer = VerdictsAnswer.safeParse(jsonIn(record.body.response));
	const verdicts = new Map<string, z.infer<typeof RawVerdict>>();
	if (answer.success) {
		for (const raw of answer.data.answers) {
			const v = RawVerdict.safeParse(raw);
			if (v.success && !verdicts.has(v.data.id)) verdicts.set(v.data.id, v.data);
		}
	}
	const out: [string, Draw][] = [];
	for (const id of asked) {
		const p = own.find((candidate) => candidate.id === id);
		if (p === undefined) continue;
		const v = verdicts.get(id);
		let verdict: Draw["verdict"] = "unclear";
		let quote: Quote | null = null;
		if (v?.verdict === "no") verdict = "denies";
		if (v?.verdict === "yes" && v.quote) {
			const sha = resolve(v.quote.sha, p.legs);
			const commit = sha === undefined ? undefined : commitOf(index, sha);
			if (sha !== undefined && commit !== undefined && quotes(commit.message, v.quote.text)) {
				verdict = "affirms";
				quote = { sha, text: v.quote.text };
			}
		}
		out.push([id, { stage, intake: record.intake, verdict, quote }]);
	}
	return out;
}

function withDraws(p: Proposal, draws: readonly Draw[]): Proposal {
	const a = draws.find((d) => d.stage === "retest-a");
	const b = draws.find((d) => d.stage === "retest-b");
	const kept = [a, b].filter((d) => d !== undefined);
	if (a === undefined || b === undefined) return { ...p, draws: kept };
	const survived = a.verdict === "affirms" && b.verdict === "affirms";
	return { ...p, draws: kept, status: survived ? "survived" : "expired" };
}

function batches<T>(items: readonly T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

function retestComplete(
	night: Night,
	own: readonly Proposal[],
	answered: ReadonlyMap<string, ModelInput>,
): boolean {
	if (!momentsAndAcrossComplete(night, answered)) return false;
	const keys = batches(own, RETEST_BATCH).map((_, i) => `b${i}`);
	return (["retest-a", "retest-b"] as const).every((stage) =>
		keys.every((key) => answered.has(keyOf(night.id, stage, key))),
	);
}

function momentsAndAcrossComplete(night: Night, answered: ReadonlyMap<string, ModelInput>): boolean {
	const moments = night.windows.every((_, w) => answered.has(keyOf(night.id, "moments", `w${w}`)));
	const across = night.windows.length < 2 || answered.has(keyOf(night.id, "across", "all"));
	return moments && across;
}

/**
 * The morning: at most five survivors, by a fixed rule. Across-window proposals first, because they are what no
 * single session showed; then those resting on the most windows, then on the most commits.
 */
function morning(own: readonly Proposal[]): Set<string> {
	const survivors = own
		.filter((p) => p.status === "survived")
		.sort(
			(x, y) =>
				Number(y.origin === "across") - Number(x.origin === "across") ||
				y.windows.length - x.windows.length ||
				y.legs.length - x.legs.length ||
				x.intake - y.intake ||
				(x.id < y.id ? -1 : 1),
		);
	return new Set(survivors.slice(0, MAX_QUESTIONS).map((p) => p.id));
}

function answerFor(
	proposal: string,
	answers: readonly NightAnswerInput[],
	rejected: Rejection[],
): Proposal["answer"] {
	for (const a of answers) {
		if (a.proposal !== proposal) continue;
		const parsed = NightAnswer.safeParse(jsonIn(a.answer));
		if (!parsed.success || (parsed.data.answer === "edit" && parsed.data.words.trim() === "")) {
			rejected.push({ intake: a.intake, because: `answer to ${proposal}: yes, no, or an edit with words` });
			continue;
		}
		return { intake: a.intake, answer: parsed.data.answer, words: parsed.data.words };
	}
	return null;
}

export function questionText(p: Proposal): string {
	const shas = p.legs.map((s) => s.slice(0, 10)).join(", ");
	const where =
		p.origin === "across" ? `across ${p.windows.length} stretches of history` : "in one stretch of history";
	return `${p.statement} (drawn ${where}, from ${p.legs.length} commit${p.legs.length === 1 ? "" : "s"}: ${shas}). Is this a decision you hold? Answer yes, no, or your own words.`;
}

function checksFrom(
	night: Night,
	own: readonly Proposal[],
	answered: ReadonlyMap<string, ModelInput>,
	index: Index,
): CheckResult[] {
	const records = [...answered.values()].filter((m) => m.body.night === night.id && m.body.stage === "check");
	const results = new Map<string, CheckResult>();
	for (const record of records) {
		const about = About.safeParse(jsonIn(record.body.about));
		const later = about.success ? (about.data.later ?? {}) : {};
		const answer = VerdictsAnswer.safeParse(jsonIn(record.body.response));
		const verdicts = new Map<string, z.infer<typeof RawVerdict>>();
		if (answer.success) {
			for (const raw of answer.data.answers) {
				const v = RawVerdict.safeParse(raw);
				if (v.success && !verdicts.has(v.data.id)) verdicts.set(v.data.id, v.data);
			}
		}
		for (const [id, shas] of Object.entries(later)) {
			if (results.has(id) || !own.some((p) => p.id === id)) continue;
			const v = verdicts.get(id);
			const said = v?.verdict === "borne-out" || v?.verdict === "contradicted" ? v.verdict : "silent";
			let quote: Quote | null = null;
			if (said !== "silent" && v?.quote) {
				const sha = resolve(v.quote.sha, shas);
				const commit = sha === undefined ? undefined : commitOf(index, sha);
				if (sha !== undefined && commit !== undefined && quotes(commit.message, v.quote.text))
					quote = { sha, text: v.quote.text };
			}
			const unquoted = said !== "silent" && quote === null;
			results.set(id, {
				proposal: id,
				verdict: unquoted ? "silent" : said,
				quote,
				later: shas.length,
				intake: record.intake,
				unquoted,
			});
		}
	}
	return [...results.values()];
}

/** The later commits a check puts beside a proposal: those sharing its files, rarer files counting for more. */
export function laterFor(proposal: Proposal, later: readonly CommitInput[]): string[] {
	const touching = new Map<string, number>();
	for (const c of later)
		for (const f of c.commit.files) touching.set(f.path, (touching.get(f.path) ?? 0) + 1);
	const mine = new Set(proposal.paths);
	return later
		.map((c, order) => ({
			sha: c.commit.sha,
			order,
			share: c.commit.files.reduce(
				(sum, f) => sum + (mine.has(f.path) ? 1 / (touching.get(f.path) ?? 1) : 0),
				0,
			),
		}))
		.filter((x) => x.share > 0)
		.sort((a, b) => b.share - a.share || a.order - b.order)
		.slice(0, CHECK_COMMITS)
		.sort((a, b) => a.order - b.order)
		.map((x) => x.sha);
}

function commitsOf(index: Index, shas: readonly string[]): Commit[] {
	return shas.flatMap((sha) => {
		const c = commitOf(index, sha);
		return c === undefined ? [] : [c];
	});
}

/** What the night still has to ask, earliest stage first. Empty when its morning is ready. */
export function pending(state: NightState, night: Night, inputs: NightInputs): Request[] {
	const index: Index = { bySha: new Map(inputs.commits.map((c) => [c.commit.sha, c])) };
	const answered = firstAnswers(inputs.models);
	const has = (stage: Stage, key: string) => answered.has(keyOf(night.id, stage, key));
	const moments = night.windows.flatMap((shas, w) =>
		has("moments", `w${w}`)
			? []
			: [
					{
						night: night.id,
						stage: "moments" as const,
						key: `w${w}`,
						about: JSON.stringify({ shas }),
						prompt: momentsPrompt(night.repository, w, night.windows.length, commitsOf(index, shas)),
					},
				],
	);
	if (moments.length > 0) return moments;
	const own = state.proposals.filter((p) => p.night === night.id);
	if (night.windows.length >= 2 && !has("across", "all")) {
		const lines: MomentLine[] = own
			.filter((p) => p.origin === "moments")
			.map((p) => ({ id: p.id, window: p.windows[0] ?? 0, statement: p.statement, legs: p.legs }));
		return [
			{
				night: night.id,
				stage: "across",
				key: "all",
				about: JSON.stringify({ windows: night.windows.length }),
				prompt: acrossPrompt(
					night.repository,
					night.windows.map((shas) => commitsOf(index, shas)),
					lines,
				),
			},
		];
	}
	const requests: Request[] = [];
	for (const stage of ["retest-a", "retest-b"] as const) {
		batches(own, RETEST_BATCH).forEach((batch, i) => {
			if (has(stage, `b${i}`)) return;
			const claims: Claim[] = batch.map((p) => ({
				id: p.id,
				statement: p.statement,
				commits: commitsOf(index, p.legs),
			}));
			requests.push({
				night: night.id,
				stage,
				key: `b${i}`,
				about: JSON.stringify({ proposals: batch.map((p) => p.id) }),
				prompt: retestPrompt(stage === "retest-a" ? "a" : "b", night.repository, claims),
			});
		});
	}
	return requests;
}

/** The commits after a night's span, from the same repository, for checking what it proposed. */
export function laterCommits(night: Night, commits: readonly CommitInput[]): CommitInput[] {
	if (night.spanEnd === null) return [];
	const end = instant(night.spanEnd);
	return commits.filter(
		(c) =>
			c.repository === night.repository &&
			instant(c.commit.committedAt) > end &&
			!(night.params.skipBots && isBot(c.commit)),
	);
}

/** What a check of a night against later history still has to ask. */
export function pendingCheck(state: NightState, night: Night, inputs: NightInputs): Request[] {
	const later = laterCommits(night, inputs.commits);
	const index: Index = { bySha: new Map(inputs.commits.map((c) => [c.commit.sha, c])) };
	const answered = firstAnswers(inputs.models);
	const own = state.proposals.filter((p) => p.night === night.id);
	const withLater = own.map((p) => ({ p, shas: laterFor(p, later) })).filter((x) => x.shas.length > 0);
	const requests: Request[] = [];
	batches(withLater, CHECK_BATCH).forEach((batch, i) => {
		if (answered.has(keyOf(night.id, "check", `c${i}`))) return;
		requests.push({
			night: night.id,
			stage: "check",
			key: `c${i}`,
			about: JSON.stringify({ later: Object.fromEntries(batch.map((x) => [x.p.id, x.shas])) }),
			prompt: checkPrompt(
				night.repository,
				batch.map((x) => ({ id: x.p.id, statement: x.p.statement, commits: commitsOf(index, x.shas) })),
			),
		});
	});
	return requests;
}

/**
 * What the held fold receives from the night. An asked proposal is held as a night proposal: shown as an open
 * question, never binding. The owner's yes or edit is a declaration in the owner's words that replaces it; a no
 * takes it out.
 */
export function heldFromNight(
	state: NightState,
	commits: readonly CommitInput[],
	answerEvents: readonly NightAnswerInput[],
	owner: string,
): { declarations: DeclarationInput[]; takenOut: string[] } {
	const eventOf = new Map(commits.map((c) => [c.commit.sha, c.event]));
	const declarations: DeclarationInput[] = [];
	const takenOut: string[] = [];
	for (const p of state.proposals) {
		if (!state.questions.some((q) => q.proposal === p.id)) continue;
		const legs = p.legs.flatMap((sha) => {
			const event = eventOf.get(sha);
			return event === undefined ? [] : [{ kind: "event" as const, id: event }];
		});
		const asked = Math.max(p.intake, ...p.draws.map((d) => d.intake));
		const nightArgs: FileDeclarationArgs = {
			statement: p.statement,
			words: p.statement,
			move: { move: "new" },
			touches: [],
			reason: p.why,
			scope: scopeOf(p),
			anchors: [],
			justifications: legs.length > 0 ? [legs] : [],
			retireWhen: null,
			declaredBy: { kind: "night-proposal", proposal: p.id },
			binding: false,
			key: p.id,
		};
		declarations.push({
			id: `dec-${p.id}`,
			intake: asked,
			event: legs[0]?.id ?? `ev-${p.intake}`,
			when: null,
			episode: null,
			args: nightArgs,
		});
		const answer = p.answer;
		if (answer === null) continue;
		if (answer.answer === "no") {
			takenOut.push(`dec-${p.id}`);
			continue;
		}
		const event = answerEvents.find((a) => a.intake === answer.intake)?.event ?? `ev-${answer.intake}`;
		const parsed = NightAnswer.safeParse(
			jsonIn(answerEvents.find((a) => a.intake === answer.intake)?.answer ?? ""),
		);
		const words = answer.answer === "edit" ? answer.words.trim() : p.statement;
		declarations.push({
			id: `dec-${answer.intake}`,
			intake: answer.intake,
			event,
			when: null,
			episode: null,
			args: {
				statement: words,
				words,
				move: { move: "replaces", target: `dec-${p.id}` },
				touches: [],
				reason: `Confirmed from night proposal ${p.id}.`,
				scope: scopeOf(p),
				anchors: [],
				justifications: [],
				retireWhen: null,
				declaredBy: {
					kind: "owner",
					owner: parsed.success ? parsed.data.owner : owner,
					verbatim: answer.answer === "edit" ? answer.words : `${answer.answer}: ${p.statement}`,
				},
				binding: true,
				key: `owner-${p.id}`,
			},
		});
	}
	return { declarations, takenOut };
}
