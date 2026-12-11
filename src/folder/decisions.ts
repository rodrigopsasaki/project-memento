// Bring decision records in as landed files: each file's contents go into intake verbatim, then the fold reads
// them through the file door.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { readDecisionRecords } from "../core/decision-record.js";
import { fold, type State } from "../core/fold.js";
import { currentEnvelope } from "../intake/envelope.js";
import { append, IntakeRefusal, readLog } from "../intake/log.js";
import { type Folder, folderAt } from "./paths.js";
import { rebuild } from "./state.js";

function git(root: string, args: string[]): string | undefined {
	try {
		return (
			execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "ignore"] })
				.toString("utf8")
				.trim() || undefined
		);
	} catch {
		return undefined;
	}
}

export interface Imported {
	readonly files: readonly string[];
	readonly state: State;
	readonly folder: Folder;
}

/** Import every decision record in a directory. With dryRun, the intake is a scratch copy and the real log is untouched. */
export function importDecisions(folder: Folder, directory: string, now: string, dryRun: boolean): Imported {
	const dir = resolve(folder.root, directory);
	if (!existsSync(dir)) throw new IntakeRefusal(`There is no directory ${directory}.`);
	const files = readdirSync(dir)
		.filter((name) => /^\d{4}-.+\.md$/.test(name))
		.sort();
	const target = dryRun ? scratchCopy(folder) : folder;
	const envelope = currentEnvelope(folder.root, folder.config, "cli");
	append(target.log, envelope, { kind: "clock", iso: now });
	for (const name of files) {
		const full = join(dir, name);
		const path = relative(folder.root, full);
		append(target.log, envelope, {
			kind: "file",
			path,
			committedBy: git(folder.root, ["log", "-1", "--format=%an", "--", path]) ?? "uncommitted",
			commit: git(folder.root, ["log", "-1", "--format=%H", "--", path]) ?? "none",
			contents: readFileSync(full, "utf8"),
		});
	}
	if (!dryRun) rebuild(target);
	return { files, state: fold(readLog(target.log).lines, readDecisionRecords), folder: target };
}

function scratchCopy(folder: Folder): Folder {
	const scratch = folderAt(mkdtempSync(join(tmpdir(), "memento-dry-run-")));
	mkdirSync(dirname(scratch.log), { recursive: true });
	if (existsSync(folder.log)) copyFileSync(folder.log, scratch.log);
	return scratch;
}
