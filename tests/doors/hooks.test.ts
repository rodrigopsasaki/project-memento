import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { IntakeBody } from "../../src/core/intake.js";
import { MAX_OFFERS, runHook } from "../../src/doors/hooks.js";
import { Store } from "../../src/doors/store.js";
import type { Folder } from "../../src/folder/paths.js";
import { append, readLog } from "../../src/intake/log.js";
import { type RunResult, Skeleton } from "../../src/skeleton/enola.js";
import { inventedEnvelope, scratchFolder } from "../support/invented.js";
import { repoRoot } from "../support/source.js";

const host = (name: string) => readFileSync(join(repoRoot, "tests", "fixtures", "hosts", name), "utf8");
const enola = (name: string) => readFileSync(join(repoRoot, "tests", "fixtures", "enola", name), "utf8");
const ok = (stdout: string): RunResult => ({ exit: 0, stdout, stderr: "" });

function setup(options: { check?: string; status?: string; enola?: boolean } = {}) {
	const folder = scratchFolder();
	const answers: Record<string, RunResult> = {
		"--version": ok("enola version 0.5.7\n"),
		"baseline pin .": ok("pinned\n"),
		"check --json .": ok(options.check ?? enola("check.json")),
	};
	const record = (body: IntakeBody) => append(folder.log, inventedEnvelope, body);
	let looks = 0;
	const deps = {
		folder,
		envelope: () => inventedEnvelope,
		skeleton: () =>
			options.enola === false
				? undefined
				: new Skeleton(
						folder.root,
						(args) => answers[args.join(" ")] ?? { exit: 2, stdout: "", stderr: "unknown" },
						record,
					),
		// The tree is clean when the session starts; every later look finds it moved, unless a test fixes it.
		changedFiles: () => (looks++ === 0 ? "" : (options.status ?? ` M notes/scratch.md\t${looks}`)),
	};
	const store = new Store(folder, () => inventedEnvelope);
	return {
		folder,
		deps,
		store,
		hook: (event: Parameters<typeof runHook>[0], payload: string) => runHook(event, payload, deps),
	};
}

const NO_CHANGE = JSON.stringify({ status: "clean", diff: { edges_added: [], edges_removed: [] } });

function blocks(said: string): string[] {
	if (said === "") return [];
	const value: unknown = JSON.parse(said);
	if (typeof value !== "object" || value === null || !("reason" in value) || typeof value.reason !== "string")
		return [];
	return value.reason.split("\n").filter((line) => /^\d+\. /.test(line));
}

function outputs(folder: Folder, to: string): string[] {
	return readLog(folder.log).lines.flatMap((l) =>
		"body" in l && l.body.kind === "output" && l.body.to === to ? [l.body.body] : [],
	);
}

const ada = (words: string) => ({ kind: "owner", owner: "Ada Quill", verbatim: words });

describe("hooks", () => {
	it("the brief names what is held here", () => {
		const { hook, store } = setup();
		store.call("declare", {
			statement: "Harbour code never imports lantern code",
			words: "w",
			move: { move: "new" },
			declaredBy: ada("w"),
		});
		const brief = hook("session-start", host("session-start.json"));
		expect(brief).toContain("Harbour code never imports lantern code");
		expect(brief).toContain("Enola pinned the structure");
		expect(setup({ enola: false }).hook("session-start", host("session-start.json"))).toContain(
			"Enola is not reachable",
		);
	});

	it("every payload is written to intake verbatim first", () => {
		const { hook, folder } = setup();
		hook("user-prompt-submit", host("user-prompt-submit.json"));
		const [first] = readLog(folder.log).lines;
		expect(first && "body" in first ? first.body : undefined).toEqual({
			kind: "hook",
			hook: "user-prompt-submit",
			payload: host("user-prompt-submit.json"),
		});
	});

	it("the debrief offers at most three", () => {
		const { hook } = setup();
		hook("session-start", host("session-start.json"));
		const offered = blocks(hook("stop", host("stop.json")));
		expect(offered.length).toBeGreaterThan(0);
		expect(offered.length).toBeLessThanOrEqual(MAX_OFFERS);
	});

	it("the debrief asks at most once per session", () => {
		const { hook } = setup();
		hook("session-start", host("session-start.json"));
		expect(blocks(hook("stop", host("stop.json")))).not.toEqual([]);
		expect(hook("stop", host("stop.json"))).toBe("");
		expect(
			hook("stop", host("stop.json").replace('"stop_hook_active":false', '"stop_hook_active":true')),
		).toBe("");
	});

	it("nothing changed means no debrief", () => {
		const { hook } = setup({ check: NO_CHANGE });
		hook("session-start", host("session-start.json"));
		expect(hook("stop", host("stop.json"))).toBe("");
	});

	it("touching a file inside a held scope is a change worth asking about", () => {
		const { hook, store } = setup({ check: NO_CHANGE, status: " M src/harbour/pier.ts\n" });
		store.call("declare", {
			statement: "The pier opens at six",
			words: "w",
			move: { move: "new" },
			declaredBy: ada("w"),
			scope: { kind: "node", anchor: { kind: "path", path: "src/harbour" } },
		});
		hook("session-start", host("session-start.json"));
		expect(blocks(hook("stop", host("stop.json")))[0]).toMatch(/touched dec-\d+ at src\/harbour\/pier.ts/);
	});

	it("a declined offer is not offered again", () => {
		const { hook, store } = setup();
		hook("session-start", host("session-start.json"));
		const offered = blocks(hook("stop", host("stop.json"))).map((line) => line.replace(/^\d+\. /, ""));
		for (const key of offered) {
			store.call("declare", {
				statement: "x",
				words: "x",
				move: { move: "new" },
				declaredBy: ada("x"),
				offer: { key, answer: "no" },
			});
		}
		hook("session-end", host("session-end.json"));
		hook("session-start", host("session-start.json"));
		const again = blocks(hook("stop", host("stop.json"))).map((line) => line.replace(/^\d+\. /, ""));
		for (const key of offered) expect(again).not.toContain(key);
	});

	it("an unoffered change leaves a marker the next brief shows", () => {
		const { hook, folder } = setup();
		hook("session-start", host("session-start.json"));
		blocks(hook("stop", host("stop.json")));
		hook("session-end", host("session-end.json"));
		expect(outputs(folder, "hook:marker")[0]).toMatch(/^offered, no answer: /);
		const brief = hook("session-start", host("session-start.json"));
		expect(brief).toContain("Left from the last session, offered and not answered:");
	});

	it("a broken store does not break the session", () => {
		const { hook, folder } = setup();
		append(folder.log, inventedEnvelope, { kind: "seed", seed: "x" });
		const torn = `${readFileSync(folder.log, "utf8")}{"half":`;
		writeFileSync(folder.log, torn);
		expect(() => hook("stop", host("stop.json"))).not.toThrow();
		expect(hook("session-start", host("session-start.json"))).toBe("");
	});
});

describe("the end of a turn", () => {
	it("an unchanged working tree skips Enola's check", () => {
		const folder = scratchFolder();
		let checks = 0;
		const deps = {
			folder,
			envelope: () => inventedEnvelope,
			skeleton: () =>
				new Skeleton(
					folder.root,
					(args) => {
						if (args[0] === "check") checks++;
						return args[0] === "check" ? ok(enola("check.json")) : ok("enola version 0.5.7\n");
					},
					(body: IntakeBody) => append(folder.log, inventedEnvelope, body),
				),
			changedFiles: () => " M src/harbour/lamp.ts\t1700000000000",
		};
		runHook("session-start", host("session-start.json"), deps);
		expect(runHook("stop", host("stop.json"), deps)).toBe("");
		expect(checks).toBe(0);
	});
});

describe("what counts as a change worth offering", () => {
	it("only relations between two modules are offered, each named once", async () => {
		const { changeKeys } = await import("../../src/doors/hooks.js");
		const { fold } = await import("../../src/core/fold.js");
		const keys = changeKeys(
			{
				added: [
					{ source: "src/harbour -> src/lanterns/wick", kind: "imports", target: "src/lanterns/wick" },
					{ source: "src/harbour.lamp", kind: "declares", target: "src/harbour" },
					{ source: "src/harbour/lamp.ts", kind: "calls", target: "src/lanterns.lightWick" },
					{ source: "src/harbour.dock", kind: "calls", target: "src/harbour.openPier" },
				],
				removed: [],
			},
			"",
			fold([]),
		);
		expect(keys).toEqual(["src/harbour now uses src/lanterns"]);
	});
});
