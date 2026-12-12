import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { Store } from "../../src/doors/store.js";
import { readLog, verifyChain } from "../../src/intake/log.js";
import { sleepWalks } from "../../src/night/walks.js";
import { HARBOUR, inventedRepo } from "../support/history.js";
import { inventedEnvelope, scratchFolder } from "../support/invented.js";
import { repoRoot } from "../support/source.js";

it("recovers a branched walk, a crossing in a peer checkout and a cited sleep hint from intake alone", async () => {
	const folder = scratchFolder();
	const store = new Store(folder, () => inventedEnvelope);
	const source = inventedRepo(HARBOUR);
	const peer = inventedRepo([
		{ message: "Read the ledger", files: { "view.ts": "readLedger()" }, when: "2031-01-04T10:00:00Z" },
	]);
	const ask = (tool: string, args: Record<string, unknown>) => {
		const answer = store.call(tool, args);
		expect(answer.ok, answer.text).toBe(true);
		return JSON.parse(answer.text);
	};
	const first = ask("start_walk", { question: "Who reads the ledger?" }).walk;
	const second = ask("start_walk", { question: "Where did the value come from?" }).walk;
	const args = { walk: first, via: "semantic", question: "Where is the reader?" };
	const parent = ask("climb", { ...args, repository: source, path: "harbour/ledger.ts" });
	const child = ask("climb", {
		...args,
		from: parent.step,
		repository: peer,
		view: "search",
		term: "readLedger",
	});
	expect(child.evidence).toContain("view.ts");
	const reason = ask("climb", { ...args, from: parent.step, path: "harbour/ledger.ts", view: "history" });
	expect(reason.evidence).toContain("Keep lantern code out");
	const ref = ask("climb", { ...args, from: child.step, path: "view.ts" });
	const crossed = ask("climb", { ...args, walk: second, repository: peer, path: "view.ts" });
	expect(crossed.crossings.map((s: { id: string }) => s.id)).toEqual([ref.step]);
	expect(store.call("climb", { ...args, from: crossed.step }).ok).toBe(false);
	expect(store.call("climb", { ...args, from: parent.step, path: "../missing" }).ok).toBe(false);
	expect(
		store.call("walk_note", { walk: first, step: crossed.step, kind: "portrait", text: "Wrong walk" }).ok,
	).toBe(false);
	ask("walk_note", { walk: first, step: ref.step, kind: "open-question", text: "Who owns rounding?" });
	ask("connect_steps", { from: parent.step, to: crossed.step, reason: "Reader of the same value" });
	const resumed = new Store(folder, () => inventedEnvelope);
	const saved = JSON.parse(resumed.call("recall_walk", { step: ref.step }).text);
	expect(saved.step.visit.evidence).toContain("readLedger()");
	expect(saved.connections).toHaveLength(1);
	expect(saved.walks[0].notes).toHaveLength(1);
	expect(saved.walks[0].steps).toHaveLength(4);
	const hint = { text: "Follow the reader when tracing a rounded amount.", steps: [ref.step, crossed.step] };
	let response = JSON.stringify({ hints: [{ ...hint, steps: [ref.step, "step-999999"] }] });
	let calls = 0;
	const deps = {
		log: folder.log,
		envelope: () => inventedEnvelope,
		adapter: {
			name: "fixture",
			model: "fixture",
			ask: async () => {
				calls++;
				return { exit: 0, response, stderr: "" };
			},
		},
	};
	await expect(sleepWalks(deps)).rejects.toThrow("at least two walks");
	expect(resumed.state().navigation.trails.hints).toEqual([]);
	response = JSON.stringify({ hints: [hint] });
	await sleepWalks(deps);
	await sleepWalks(deps);
	expect(calls).toBe(2);
	expect(JSON.parse(resumed.call("recall_walk", { walk: second }).text).hints).toEqual([hint]);
	expect(resumed.state().held.items).toEqual([]);
	expect(verifyChain(readLog(folder.log).lines)).toEqual([]);
});

it("keeps independent agent processes on a single intake chain", async () => {
	const folder = scratchFolder();
	await Promise.all(
		Array.from({ length: 6 }, (_, i) =>
			promisify(execFile)(
				process.execPath,
				[
					join(repoRoot, "dist", "cli.js"),
					"call",
					"start_walk",
					JSON.stringify({ question: `Where is branch ${i}?` }),
				],
				{ cwd: folder.root },
			),
		),
	);
	expect(verifyChain(readLog(folder.log).lines)).toEqual([]);
	expect(new Store(folder, () => inventedEnvelope).state().navigation.trails.walks).toHaveLength(6);
});
