// A repository's history as Memento reads it. A commit is its authors' words about a change: kept verbatim as git
// printed it, parsed here without touching disk. Nothing drawn from it binds (invariant 5).
import { z } from "zod";

/**
 * The format the history door asks git for. Each commit starts with a record separator; its fields are split by a
 * unit separator; the files changed follow as `git log --numstat` lines.
 */
export const GIT_LOG_FORMAT = "%x1e%H%x1f%P%x1f%an%x1f%aI%x1f%cn%x1f%cI%x1f%B%x1f";
export const RECORD = "\u001e";
const UNIT = "\u001f";

export const ChangedFile = z.strictObject({
	path: z.string().min(1),
	added: z.int().min(0).nullable(),
	removed: z.int().min(0).nullable(),
});
export type ChangedFile = z.infer<typeof ChangedFile>;

export const Commit = z.strictObject({
	sha: z.string().regex(/^[0-9a-f]{40,64}$/),
	parents: z.array(z.string()),
	author: z.string(),
	authoredAt: z.iso.datetime({ offset: true }),
	committer: z.string(),
	committedAt: z.iso.datetime({ offset: true }),
	message: z.string(),
	files: z.array(ChangedFile),
});
export type Commit = z.infer<typeof Commit>;

/** Split `git log --format=GIT_LOG_FORMAT --numstat` output into one raw text per commit, each kept whole. */
export function splitLog(output: string): string[] {
	return output
		.split(RECORD)
		.slice(1)
		.map((chunk) => `${RECORD}${chunk}`);
}

/** The path a numstat line ends with, after a rename: `a/{old => new}/b` and `old => new` both give the new one. */
export function landedPath(path: string): string {
	return path
		.replace(/\{[^{}]* => ([^{}]*)\}/g, "$1")
		.replace(/^.* => /, "")
		.replace(/\/\/+/g, "/");
}

function count(text: string | undefined): number | null {
	if (text === undefined || text === "-") return null;
	const n = Number(text);
	return Number.isInteger(n) && n >= 0 ? n : null;
}

/** Parse one raw commit. A text that is not one gives a sentence, never a throw. */
export function parseCommit(raw: string): { commit: Commit } | { because: string } {
	if (!raw.startsWith(RECORD)) return { because: "a commit record starts with a record separator" };
	const fields = raw.slice(1).split(UNIT);
	if (fields.length !== 8) return { because: `a commit record has 8 fields, this one ${fields.length}` };
	const [sha, parents, author, authoredAt, committer, committedAt, message, stat] = fields;
	const files: ChangedFile[] = [];
	for (const line of (stat ?? "").split("\n")) {
		if (line.trim() === "") continue;
		const [added, removed, ...rest] = line.split("\t");
		const path = rest.join("\t");
		if (path === "") continue;
		files.push({ path: landedPath(path), added: count(added), removed: count(removed) });
	}
	const parsed = Commit.safeParse({
		sha,
		parents: (parents ?? "").split(" ").filter((p) => p !== ""),
		author,
		authoredAt,
		committer,
		committedAt,
		message: (message ?? "").replace(/\n+$/, ""),
		files,
	});
	return parsed.success
		? { commit: parsed.data }
		: { because: parsed.error.issues[0]?.message ?? "not a commit" };
}

export function subjectOf(commit: Commit): string {
	return commit.message.split("\n")[0] ?? "";
}

/** Whitespace-insensitive, case-sensitive: is this quote word for word in the text? */
export function quotes(text: string, quote: string): boolean {
	const squash = (s: string) => s.replace(/\s+/g, " ").trim();
	const q = squash(quote);
	return q.length > 0 && squash(text).includes(q);
}

/** Milliseconds since 1970 for an ISO time with an offset, computed by hand so the core needs no clock object. */
export function instant(iso: string): number {
	const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/.exec(iso);
	if (m === null) return Number.NaN;
	const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6]].map(Number);
	if ([y, mo, d, h, mi, s].some((n) => n === undefined || Number.isNaN(n))) return Number.NaN;
	const year = (y ?? 0) - ((mo ?? 0) <= 2 ? 1 : 0);
	const era = Math.floor(year / 400);
	const yoe = year - era * 400;
	const month = mo ?? 1;
	const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + (d ?? 1) - 1;
	const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
	const days = era * 146097 + doe - 719468;
	const zone = m[8] ?? "Z";
	const offset =
		zone === "Z"
			? 0
			: (zone.startsWith("-") ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6)));
	const ms = Number(`0.${m[7] ?? "0"}`) * 1000;
	return ((days * 24 + (h ?? 0)) * 60 + (mi ?? 0) - offset) * 60000 + (s ?? 0) * 1000 + ms;
}
