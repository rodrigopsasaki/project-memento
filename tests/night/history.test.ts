import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { fold } from "../../src/core/fold.js";
import { instant, landedPath, parseCommit, splitLog } from "../../src/core/history.js";
import { readLog } from "../../src/intake/log.js";
import { gitLog, importHistory } from "../../src/night/history.js";
import { HARBOUR, inventedRepo } from "../support/history.js";
import { inventedEnvelope, scratchFolder } from "../support/invented.js";

describe("history door", () => {
	it("a commit enters intake as git printed it", () => {
		const repo = inventedRepo(HARBOUR);
		const folder = scratchFolder();
		const result = importHistory(folder.log, inventedEnvelope, { repo, label: "harbour" });
		expect(result).toMatchObject({ repository: "harbour", read: 7, added: 7, refused: 0 });
		const printed = splitLog(gitLog(repo, []));
		const kept = readLog(folder.log).lines.flatMap((line) =>
			"body" in line && line.body.kind === "commit" ? [line.body.raw] : [],
		);
		expect(kept).toEqual(printed);
		const first = parseCommit(kept[1] ?? "");
		expect("commit" in first && first.commit.message).toBe(
			"Keep lantern code out of harbour\n\nHarbour never imports lantern; lantern reads harbour.",
		);
		const state = fold(readLog(folder.log).lines);
		const committed = state.journal.events.filter((e) => e.actor === "committer");
		expect(committed.map((e) => e.body)[0]).toBe("Start the harbour ledger");
		// The repository read is left as it was.
		expect(execFileSync("git", ["status", "--porcelain"], { cwd: repo }).toString()).toBe("");
	});

	it("importing the same history twice adds nothing", () => {
		const repo = inventedRepo(HARBOUR);
		const folder = scratchFolder();
		importHistory(folder.log, inventedEnvelope, { repo, label: "harbour" });
		const again = importHistory(folder.log, inventedEnvelope, { repo, label: "harbour" });
		expect(again.added).toBe(0);
		expect(readLog(folder.log).lines).toHaveLength(7);
	});

	it("reads a rename as the path the file landed at", () => {
		expect(landedPath("src/{old => new}/a.ts")).toBe("src/new/a.ts");
		expect(landedPath("a.ts => b.ts")).toBe("b.ts");
	});

	it("tells time the same way the platform does, without a clock", () => {
		for (const iso of ["2025-03-02T10:11:12+02:00", "2020-02-29T00:00:00Z", "1999-12-31T23:59:59.5-05:30"]) {
			expect(instant(iso)).toBe(Date.parse(iso));
		}
	});
});
