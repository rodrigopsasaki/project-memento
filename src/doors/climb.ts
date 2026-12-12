import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import type { z } from "zod";
import type { IntakeBody } from "../core/intake.js";
import type { Climb, Step, Visit } from "../core/walks.js";
import { Skeleton, spawnEnola } from "../skeleton/enola.js";

function gitReader(record: (body: IntakeBody) => void) {
	return (repository: string, args: string[], allowNoMatch = false): string => {
		const result = spawnSync("git", ["--no-pager", "--literal-pathspecs", "-C", repository, ...args], {
			encoding: "utf8",
			maxBuffer: 8 * 1024 * 1024,
			timeout: 20000,
		});
		record({
			kind: "tool-output",
			tool: "git-read",
			output: JSON.stringify({
				repository,
				args,
				exit: result.status,
				stdout: result.stdout,
				stderr: result.stderr,
				error: result.error?.message,
			}),
		});
		if (allowNoMatch && result.status === 1) return "";
		if (result.status !== 0)
			throw new Error(result.error?.message ?? (result.stderr.trim() || "Git could not complete the read."));
		return result.stdout;
	};
}

/** Read one page of a committed Git object. Neither checkout is changed by a climb. */
export function visit(
	root: string,
	call: number,
	args: z.infer<typeof Climb>,
	record: (body: IntakeBody) => void,
	parent?: Step,
): Visit {
	const git = gitReader(record);
	const requested =
		args.repository === undefined ? (parent?.visit.repository ?? root) : resolve(root, args.repository);
	const repository = realpathSync(git(requested, ["rev-parse", "--show-toplevel"]).trimEnd());
	const ref = args.revision ?? (parent?.visit.repository === repository ? parent.visit.revision : "HEAD");
	const revision = git(repository, ["rev-parse", "--verify", `${ref}^{commit}`]).trim();
	const path = args.path;
	if (
		path !== "" &&
		path.split("/").some((part) => part === "" || part === ".." || part === "." || part.includes("\0"))
	)
		throw new Error("Use a repository-relative path, or omit path for the root.");
	const object = `${revision}:${path}`;
	const type = git(repository, ["cat-file", "-t", object]).trim();
	const limit = 60;
	let rows: string[];
	let more = false;
	if (args.view === "symbol") {
		if (!args.term || path)
			throw new Error("For an Enola working-tree lookup, supply a symbol name in term and omit path.");
		if (revision !== git(repository, ["rev-parse", "HEAD"]).trim())
			throw new Error("Symbol lookup uses the working tree. Choose HEAD or inspect the historical source.");
		const skeleton = new Skeleton(repository, spawnEnola, (body) =>
			record(body.kind === "enola" ? { ...body, command: `${body.command} (cwd ${repository})` } : body),
		);
		skeleton.version();
		rows = skeleton.stampNames([args.term]).map((stamp) => JSON.stringify(stamp));
		more = rows.length > args.offset + limit;
		rows = rows.slice(args.offset, args.offset + limit);
	} else if (args.view === "search" || args.view === "commit") {
		let raw: string;
		if (args.view === "search") {
			if (!args.term) throw new Error("Supply a literal search term.");
			raw = git(
				repository,
				["grep", "--no-color", "-n", "-I", "-F", "-e", args.term, revision, "--", ...(path ? [path] : [])],
				true,
			);
		} else {
			raw = git(repository, ["show", "-s", "--format=%H%n%an <%ae>%n%as%n%B", revision]);
		}
		rows = raw.trimEnd().split("\n").filter(Boolean);
		more = rows.length > args.offset + limit;
		rows = rows.slice(args.offset, args.offset + limit);
	} else if (args.view === "history") {
		const raw = git(repository, [
			"log",
			"--no-color",
			"--format=%H %as %an %s",
			`--skip=${args.offset}`,
			`--max-count=${limit + 1}`,
			revision,
			"--",
			...(path ? [path] : []),
		]);
		rows = raw.trimEnd().split("\n").filter(Boolean);
		more = rows.length > limit;
	} else {
		if (type === "tree") {
			rows = git(repository, ["ls-tree", "-z", object]).split("\0").filter(Boolean);
		} else if (type === "blob") {
			if (Number(git(repository, ["cat-file", "-s", object])) > 4 * 1024 * 1024)
				throw new Error("This blob exceeds the 4 MiB source limit. Use its history view.");
			const content = git(repository, ["cat-file", "blob", object]);
			if (content.includes("\0")) throw new Error("This is a binary blob. Use its history view.");
			rows = content.split("\n");
			if (rows.at(-1) === "") rows.pop();
		} else throw new Error("This entry points to a separate Git repository. Climb its local checkout.");
		more = rows.length > args.offset + limit;
		rows = rows.slice(args.offset, args.offset + limit);
	}
	const evidence = rows
		.slice(0, limit)
		.map(
			(row, i) =>
				`${args.offset + i + 1}\t${row.length > 2000 ? `${row.slice(0, 2000)}… [line clipped]` : row}`,
		)
		.join("\n");
	return {
		basis: args.view === "symbol" ? "working-tree" : "commit",
		call,
		repository,
		revision,
		path,
		evidence,
		nextOffset: more ? args.offset + limit : null,
	};
}
