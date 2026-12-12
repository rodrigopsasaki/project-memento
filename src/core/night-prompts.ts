// The night's questions, as data. Each is the whole instruction a model sees; the commits follow it. The wording
// matters to the re-test: retest-a and retest-b ask the same thing in two different ways.
import { type Commit, subjectOf } from "./history.js";

export const SHORT = 10;

function clip(text: string, max: number): string {
	return text.length <= max ? text : `${text.slice(0, max)} [… ${text.length - max} more characters]`;
}

export function renderCommit(commit: Commit, room: { message: number; files: number }): string {
	const head = `commit ${commit.sha.slice(0, SHORT)} · ${commit.committedAt.slice(0, 10)} · ${commit.author}`;
	const message = clip(commit.message.trim(), room.message)
		.split("\n")
		.map((line) => `    ${line}`)
		.join("\n");
	const shown = commit.files.slice(0, room.files).map((f) => {
		const counts = f.added === null ? "binary" : `+${f.added} -${f.removed ?? 0}`;
		return `${f.path} (${counts})`;
	});
	const more = commit.files.length - shown.length;
	const files =
		room.files === 0
			? ""
			: `\n    files: ${shown.join(", ") || "none listed"}${more > 0 ? `, and ${more} more` : ""}`;
	return `${head}\n${message}${files}`;
}

export function renderLine(commit: Commit, window: number): string {
	return `w${window} ${commit.sha.slice(0, SHORT)} ${commit.committedAt.slice(0, 10)} ${clip(subjectOf(commit), 200)}`;
}

const JSON_ONLY = "Answer with JSON only, no prose before or after it.";

export function momentsPrompt(
	repository: string,
	window: number,
	of: number,
	commits: readonly Commit[],
): string {
	return `You are reading part of the commit history of the repository "${repository}" (window ${window + 1} of ${of}), for a store that keeps what a project has decided. Below are ${commits.length} commits, oldest first.

Question: what did these commits settle? A settled thing is a decision a maintainer would expect the next contributor to keep to: a rule, a convention, a choice between alternatives, something dropped or reversed, a boundary the code must respect. Leave out changes that settle nothing (typo fixes, version bumps, dependency bumps, one-off bug fixes). Use only what is written below, not anything you may know about this project from elsewhere.

For each settled thing give:
- statement: the decision in one plain sentence, present tense, as the project now holds it.
- kind: "declaration" for a decision, "revision" when it replaces an earlier decision.
- why: one sentence on what in the commits shows it.
- legs: the short shas of the commits it rests on.
- quotes: at least one quote, each copied word for word from the message of one of those commits, with that commit's short sha.

At most 6. If nothing was settled, return an empty list. ${JSON_ONLY} Shape:
{"proposals":[{"statement":"...","kind":"declaration","why":"...","legs":["<sha>"],"quotes":[{"sha":"<sha>","text":"..."}]}]}

Commits:

${commits.map((c) => renderCommit(c, { message: 1500, files: 12 })).join("\n\n")}
`;
}

export interface MomentLine {
	readonly id: string;
	readonly window: number;
	readonly statement: string;
	readonly legs: readonly string[];
}

export function acrossPrompt(
	repository: string,
	windows: readonly (readonly Commit[])[],
	moments: readonly MomentLine[],
): string {
	const momentText =
		moments.length === 0
			? "(none)"
			: moments
					.map(
						(m) =>
							`- ${m.id} (w${m.window}): ${m.statement} [${m.legs.map((s) => s.slice(0, SHORT)).join(", ")}]`,
					)
					.join("\n");
	const lines = windows.flatMap((commits, w) =>
		commits.map((c) => `${renderLine(c, w)}${bodyHint(c)}${filesHint(c)}`),
	);
	return `You are reading the commit history of the repository "${repository}", for a store that keeps what a project has decided. The history is split into ${windows.length} windows, w0 oldest. Another reader looked at each window alone and drew the statements listed first.

Your question is different: what can only be seen across windows, and no single window shows?
- recurrence: the same kind of change made again and again, which shows a convention nobody wrote down;
- drift: something done or decided in one window and undone, reversed or replaced in a later one;
- lift: several specific decisions that are cases of one general rule;
- exception: a rule the history keeps, with a place where it deliberately does not apply.

For each give:
- statement: one plain sentence, present tense, as the project now holds it.
- kind: "declaration" for a convention shown by recurrence, "revision" for drift, "lift" or "exception".
- why: one sentence naming the pattern.
- legs: the short shas it rests on. They must come from at least two different windows.
- quotes: at least one quote, each copied word for word from the subject or message shown for one of those commits, with its short sha.

At most 8. Use only what is written below. ${JSON_ONLY} Shape:
{"proposals":[{"statement":"...","kind":"declaration","why":"...","legs":["<sha>","<sha>"],"quotes":[{"sha":"<sha>","text":"..."}]}]}

Statements drawn window by window:
${momentText}

Commits, one per line (window, short sha, date, subject, then the start of the message body and the folders touched):
${lines.join("\n")}
`;
}

function bodyHint(commit: Commit): string {
	const body = commit.message.split("\n").slice(1).join(" ").replace(/\s+/g, " ").trim();
	return body === "" ? "" : ` — ${clip(body, 240)}`;
}

function filesHint(commit: Commit): string {
	const folders = [...new Set(commit.files.map((f) => f.path.split("/").slice(0, -1).join("/") || "."))];
	return folders.length === 0
		? ""
		: ` {${folders.slice(0, 4).join(", ")}${folders.length > 4 ? ` +${folders.length - 4}` : ""}}`;
}

export interface Claim {
	readonly id: string;
	readonly statement: string;
	readonly commits: readonly Commit[];
}

function claimsText(claims: readonly Claim[], room: { message: number; files: number }): string {
	return claims
		.map(
			(c) =>
				`### ${c.id}\nClaim: ${c.statement}\n\n${c.commits.map((commit) => renderCommit(commit, room)).join("\n\n")}`,
		)
		.join("\n\n");
}

export function retestPrompt(wording: "a" | "b", repository: string, claims: readonly Claim[]): string {
	const ask =
		wording === "a"
			? `For each claim below, read only the commits listed under it. Do those commits show that the project has settled what the claim says? Answer "yes" or "no".`
			: `Someone summarised a few commits of a project in one sentence each. For each summary below, imagine the people who made those commits reading it. Would they say "yes, that is how we work now"? Or would they say it overstates what happened, misreads it, or turns a one-off change into a rule? Answer "yes" only if the commits themselves support it, otherwise "no".`;
	return `These are commits from the repository "${repository}". ${ask}

With "yes", copy one quote word for word from the message of one of the commits listed under that item, with its short sha. With "no", the quote is null. Use only what is written here. ${JSON_ONLY} Shape:
{"answers":[{"id":"<id>","verdict":"yes","quote":{"sha":"<sha>","text":"..."}}]}

${claimsText(claims, { message: 1200, files: 8 })}
`;
}

export function checkPrompt(repository: string, claims: readonly Claim[]): string {
	return `Each claim below was drawn from an earlier part of the commit history of the repository "${repository}". Under it are later commits that touch the same files. Do the later commits bear the claim out (they keep to it or build on it), contradict it (they undo it, replace it or go against it), or say nothing either way? Use only what is written here.

For "borne-out" or "contradicted", copy one quote word for word from the message of one of the later commits listed under that claim, with its short sha. For "silent", the quote is null. ${JSON_ONLY} Shape:
{"answers":[{"id":"<id>","verdict":"borne-out","quote":{"sha":"<sha>","text":"..."}}]}

${claimsText(claims, { message: 600, files: 6 })}
`;
}
