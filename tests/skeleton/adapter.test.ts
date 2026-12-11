import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { IntakeBody } from "../../src/core/intake.js";
import { type EnolaRunner, type RunResult, Skeleton, SkeletonRefusal } from "../../src/skeleton/enola.js";
import { readSource, repoRoot, tsFilesUnder } from "../support/source.js";

const fixture = (name: string) => readFileSync(join(repoRoot, "tests", "fixtures", "enola", name), "utf8");

function recordedEnola(answers: Record<string, RunResult>): { run: EnolaRunner; calls: string[] } {
	const calls: string[] = [];
	const run: EnolaRunner = (args) => {
		const key = args[0] === "locate" ? `locate ${args[1]}` : args.join(" ");
		calls.push(key);
		const answer = answers[key];
		if (answer === undefined) throw new Error(`no recorded answer for enola ${key}`);
		return answer;
	};
	return { run, calls };
}

const ok = (stdout: string): RunResult => ({ exit: 0, stdout, stderr: "" });

function skeleton(answers: Record<string, RunResult>, facts = "") {
	const recorded: IntakeBody[] = [];
	const { run, calls } = recordedEnola(answers);
	const s = new Skeleton(
		"/invented/lantern-works",
		run,
		(body) => recorded.push(body),
		() => facts,
	);
	return { s, recorded, calls };
}

describe("skeleton", () => {
	it("every status maps to its action", () => {
		const { s } = skeleton(
			{
				"locate --names": ok(fixture("locate-names.json")),
				"locate --stamps": ok(fixture("locate-stamps.json")),
				"--generate .": ok(""),
			},
			fixture("facts-renamed.jsonl"),
		);
		const stamps = s.stampNames(["lightWick", "Lantern.brightness", "openPier"]);
		const actions = s.checkStamps(stamps).map((a) => a.action);
		expect(actions).toEqual(["look-again", "replace-stamp", "replace-stamp"]);
	});

	it("gone is retried against the inner hash", () => {
		const { s, calls } = skeleton(
			{
				"locate --names": ok(fixture("locate-names.json")),
				"locate --stamps": ok(fixture("locate-stamps.json")),
				"--generate .": ok(""),
			},
			fixture("facts-renamed.jsonl"),
		);
		const [, renamed] = s.checkStamps(s.stampNames(["lightWick", "Lantern.brightness", "openPier"]));
		expect(renamed?.action === "replace-stamp" ? renamed.to.name : undefined).toBe(
			"src/lanterns.Lantern.glow",
		);
		expect(calls).toContain("--generate .");
		const { s: none } = skeleton(
			{
				"locate --names": ok(fixture("locate-names.json")),
				"locate --stamps": ok(fixture("locate-stamps.json")),
				"--generate .": ok(""),
			},
			"",
		);
		expect(none.checkStamps(none.stampNames(["x"]))[1]?.action).toBe("ask");
	});

	it("Enola output is intake before it is parsed", () => {
		const { s, recorded } = skeleton({ "check --json .": ok("this is not json") });
		expect(() => s.changeCheck()).toThrow(SkeletonRefusal);
		expect(recorded).toEqual([
			{ kind: "enola", command: "enola check --json .", exit: 0, stdout: "this is not json", stderr: "" },
		]);
	});

	it("the change check reports added and removed edges", () => {
		const { s } = skeleton({ "check --json .": ok(fixture("check.json")) });
		const change = s.changeCheck();
		expect(change.added).toContainEqual(
			expect.objectContaining({ source: "src/lanterns -> src/port/pier", kind: "imports" }),
		);
		expect(change.removed.length).toBeGreaterThan(0);
	});

	it("a check with only additions is read, as the real 0.5.7 prints it", () => {
		const { s } = skeleton({ "check --json .": ok(fixture("check-added-only.json")) });
		const change = s.changeCheck();
		expect(change.added.map((e) => e.kind).sort()).toEqual(["calls", "declares", "imports"]);
		expect(change.removed).toEqual([]);
	});

	it("a different Enola version is refused", () => {
		expect(() => skeleton({ "--version": ok("enola version 0.6.0\n") }).s.version()).toThrow(
			"pinned to Enola 0.5.7",
		);
		expect(skeleton({ "--version": ok("enola version 0.5.7\n") }).s.version()).toBe("0.5.7");
		// The real 0.5.7 binary prints its version on stderr.
		expect(
			skeleton({ "--version": { exit: 0, stdout: "", stderr: "enola version 0.5.7\n" } }).s.version(),
		).toBe("0.5.7");
	});

	it("only src/skeleton calls enola", () => {
		const outside = tsFilesUnder("src").filter((file) => !file.startsWith("src/skeleton/"));
		const offenders = outside.filter((file) => {
			const source = readSource(file).replace(/\/\/[^\n]*/g, "");
			return (
				/(spawn|exec)\w*\(\s*["'`][^"'`]*enola/.test(source) || /process\.env\.MEMENTO_ENOLA/.test(source)
			);
		});
		expect(offenders).toEqual([]);
	});
});
