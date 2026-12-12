// An invented repository with an invented history, made with real git in a scratch folder.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export interface InventedCommit {
	readonly message: string;
	readonly files: Readonly<Record<string, string>>;
	readonly when: string;
	readonly author?: string;
}

export function inventedRepo(commits: readonly InventedCommit[]): string {
	const dir = mkdtempSync(join(tmpdir(), "memento-history-"));
	const git = (args: string[], env: Record<string, string> = {}) =>
		execFileSync("git", args, {
			cwd: dir,
			env: { ...process.env, ...env },
			stdio: ["ignore", "pipe", "pipe"],
		});
	git(["init", "-q", "-b", "main"]);
	for (const c of commits) {
		for (const [path, text] of Object.entries(c.files)) {
			mkdirSync(join(dir, dirname(path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		git(["add", "-A"]);
		const who = c.author ?? "Ada Quill";
		git(["commit", "--no-gpg-sign", "-q", "-m", c.message], {
			GIT_AUTHOR_NAME: who,
			GIT_AUTHOR_EMAIL: "ada@example.invalid",
			GIT_COMMITTER_NAME: who,
			GIT_COMMITTER_EMAIL: "ada@example.invalid",
			GIT_AUTHOR_DATE: c.when,
			GIT_COMMITTER_DATE: c.when,
		});
	}
	return dir;
}

/** Harbour and lantern: an invented project whose history settles a few things. */
export const HARBOUR: readonly InventedCommit[] = [
	{ message: "Start the harbour ledger", files: { "harbour/ledger.ts": "a" }, when: "2031-01-02T10:00:00Z" },
	{
		message: "Keep lantern code out of harbour\n\nHarbour never imports lantern; lantern reads harbour.",
		files: { "harbour/ledger.ts": "b" },
		when: "2031-01-03T10:00:00Z",
	},
	{
		message: "Bump tidewater to 2.1",
		files: { "package.json": "1" },
		when: "2031-01-04T10:00:00Z",
		author: "tidebot[bot]",
	},
	{
		message: "Write every amount in cents",
		files: { "harbour/amount.ts": "c" },
		when: "2031-01-05T10:00:00Z",
	},
	{
		message: "Lantern reads harbour through the ledger only",
		files: { "lantern/view.ts": "d" },
		when: "2031-01-06T10:00:00Z",
	},
	{
		message: "Amounts in cents in lantern too",
		files: { "lantern/amount.ts": "e" },
		when: "2031-01-07T10:00:00Z",
	},
	{ message: "Drop the float amounts", files: { "harbour/amount.ts": "f" }, when: "2031-01-08T10:00:00Z" },
];

/** What came after: one later commit keeps to the cents rule, one goes against the import boundary. */
export const HARBOUR_LATER: readonly InventedCommit[] = [
	{ message: "Cents for refunds as well", files: { "harbour/amount.ts": "g" }, when: "2031-02-01T10:00:00Z" },
	{
		message: "Let harbour import the lantern palette",
		files: { "harbour/ledger.ts": "h" },
		when: "2031-02-02T10:00:00Z",
	},
];
