// The history door: a local repository's commits into intake, verbatim as git printed them. It only reads the
// repository; nothing is written there.
import { spawnSync } from "node:child_process";
import { basename, resolve } from "node:path";
import { GIT_LOG_FORMAT, parseCommit, splitLog } from "../core/history.js";
import type { Envelope, IntakeBody } from "../core/intake.js";
import { appendMany, IntakeRefusal, readLog } from "../intake/log.js";

export interface HistoryOptions {
	readonly repo: string;
	/** A name for the repository in intake. Defaults to its folder's name. */
	readonly label?: string | undefined;
	/** Anything `git log` takes to choose commits: a range, --since, --until. */
	readonly select?: readonly string[];
}

export interface Imported {
	readonly repository: string;
	readonly read: number;
	readonly added: number;
	readonly refused: number;
}

/** Run git log on the repository, oldest first. */
export function gitLog(repo: string, select: readonly string[]): string {
	const result = spawnSync(
		"git",
		[
			"-C",
			repo,
			"log",
			"--reverse",
			"--no-color",
			"--no-renames",
			`--format=${GIT_LOG_FORMAT}`,
			"--numstat",
			...select,
		],
		{ encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 },
	);
	if (result.error !== undefined)
		throw new IntakeRefusal(`git could not be started: ${result.error.message}.`);
	if (result.status !== 0) throw new IntakeRefusal(`git log failed in ${repo}: ${result.stderr.trim()}.`);
	return result.stdout;
}

export function importHistory(
	logPath: string,
	envelope: Envelope,
	options: HistoryOptions,
	run: (repo: string, select: readonly string[]) => string = gitLog,
): Imported {
	const repository = options.label ?? basename(resolve(options.repo));
	const seen = new Set<string>();
	for (const line of readLog(logPath).lines) {
		if ("body" in line && line.body.kind === "commit") seen.add(`${line.body.repository}@${line.body.sha}`);
	}
	const bodies: IntakeBody[] = [];
	let read = 0;
	let refused = 0;
	for (const raw of splitLog(run(options.repo, options.select ?? []))) {
		read++;
		const parsed = parseCommit(raw);
		if ("because" in parsed) {
			refused++;
			continue;
		}
		const key = `${repository}@${parsed.commit.sha}`;
		if (seen.has(key)) continue;
		seen.add(key);
		bodies.push({ kind: "commit", repository, sha: parsed.commit.sha, raw });
	}
	appendMany(logPath, envelope, bodies);
	return { repository, read, added: bodies.length, refused };
}
