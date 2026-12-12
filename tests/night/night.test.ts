import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalJson } from "../../src/core/canonical.js";
import { fold } from "../../src/core/fold.js";
import { gate } from "../../src/core/gate.js";
import { NIGHT_OFFER } from "../../src/core/journal.js";
import { MAX_QUESTIONS } from "../../src/core/night.js";
import { Store } from "../../src/doors/store.js";
import { append, readLog } from "../../src/intake/log.js";
import { importHistory } from "../../src/night/history.js";
import { exchangeAdapter } from "../../src/night/model.js";
import { check, sleep } from "../../src/night/run.js";
import { HARBOUR, HARBOUR_LATER, inventedRepo } from "../support/history.js";
import { inventedEnvelope, scratchFolder } from "../support/invented.js";
import { recordedModel, type Script } from "../support/night.js";
import { codeOnly, readSource, tsFilesUnder } from "../support/source.js";

async function night(script: Script = {}, window = 3) {
	const folder = scratchFolder();
	importHistory(folder.log, inventedEnvelope, { repo: inventedRepo(HARBOUR), label: "harbour" });
	const model = recordedModel(folder.log, script);
	const result = await sleep(
		{ log: folder.log, envelope: () => inventedEnvelope, adapter: model },
		{ window },
	);
	const state = fold(readLog(folder.log).lines);
	return { folder, model, result, state };
}

function answer(log: string, proposal: string, said: "yes" | "no" | "edit", words = "") {
	append(log, inventedEnvelope, {
		kind: "owner-answer",
		offer: `${NIGHT_OFFER}${proposal}`,
		answer: JSON.stringify({ answer: said, words, owner: "Ada Quill" }),
	});
	return fold(readLog(log).lines);
}

describe("night", () => {
	it("the night replays from intake without the model", async () => {
		const { folder, model, result, state } = await night({ deniedByB: "Start the harbour ledger" });
		expect(result.kind).toBe("morning");
		expect(model.calls.length).toBeGreaterThan(0);
		expect(state.night.proposals.length).toBe(7);
		const lines = readLog(folder.log).lines;
		const prompts = lines.flatMap((l) => ("body" in l && l.body.kind === "model" ? [l.body.prompt] : []));
		expect(prompts).toEqual(model.calls.map((c) => c.prompt));
		expect(canonicalJson(fold(lines))).toBe(canonicalJson(state));
		// Bots are not read: the dependency bump is in intake but in no window.
		expect(state.night.nights[0]?.commits).toHaveLength(6);
	});

	it("a quote that is not in the commit is refused", async () => {
		const { state } = await night({ badQuote: true });
		expect(state.night.proposals.filter((p) => p.origin === "moments")).toHaveLength(0);
		expect(state.night.rejected.some((r) => r.because.includes("is not in"))).toBe(true);
	});

	it("an across-window proposal must span two windows", async () => {
		const { state } = await night({ acrossInOneWindow: true });
		expect(state.night.proposals.filter((p) => p.origin === "across")).toHaveLength(0);
		expect(state.night.rejected.some((r) => r.because.includes("one window only"))).toBe(true);
	});

	it("a proposal survives only when both rewordings affirm it", async () => {
		const { state } = await night({ deniedByB: "Start the harbour ledger" });
		const denied = state.night.proposals.find((p) => p.statement.includes("Start the harbour ledger"));
		expect(denied?.status).toBe("expired");
		expect(denied?.draws.map((d) => d.verdict)).toEqual(["affirms", "denies"]);
		const others = state.night.proposals.filter((p) => p !== denied);
		expect(others.every((p) => p.status === "asked" || p.status === "survived")).toBe(true);
	});

	it("the morning asks at most five", async () => {
		const { state } = await night({ perWindow: 3 });
		expect(state.night.proposals.filter((p) => p.status !== "expired").length).toBeGreaterThan(MAX_QUESTIONS);
		expect(state.night.questions).toHaveLength(MAX_QUESTIONS);
		// What no single window showed comes first.
		const first = state.night.proposals.find((p) => p.id === state.night.questions[0]?.proposal);
		expect(first?.origin).toBe("across");
	});

	it("a night proposal never binds", async () => {
		const { folder, state } = await night();
		const asked = state.held.items.filter((i) => i.standing.authority === "night-proposal");
		expect(asked.length).toBe(state.night.questions.length);
		expect(asked.every((i) => !i.declaration.binding)).toBe(true);
		expect(gate(state.held, { paths: ["harbour/amount.ts", "lantern/amount.ts"], stamps: [] })).toHaveLength(
			0,
		);
		const where = new Store(folder, () => inventedEnvelope).call("where", { anchor: "harbour/amount.ts" });
		expect(where.text).toContain("Open questions from the night");
		expect(where.text).not.toContain("Open questions: none");
	});

	it("the owner's yes binds in the owner's words", async () => {
		const { folder, state } = await night();
		const q = state.night.questions[0];
		if (q === undefined) throw new Error("no question");
		const after = answer(folder.log, q.proposal, "edit", "Amounts are integers of cents, everywhere.");
		const mine = after.held.items.find(
			(i) => i.declaration.body.statement === "Amounts are integers of cents, everywhere.",
		);
		expect(mine?.declaration.binding).toBe(true);
		expect(mine?.declaration.declaredBy).toMatchObject({ kind: "owner", owner: "Ada Quill" });
		expect(
			after.held.items.find((i) => i.declaration.id === `dec-${q.proposal}`)?.standing.applicability.live,
		).toBe(false);
		expect(
			gate(after.held, { paths: ["harbour/amount.ts"], stamps: [] }).map((i) => i.declaration.id),
		).toEqual([mine?.declaration.id]);
	});

	it("the owner's no takes a proposal out for good", async () => {
		const { folder, state } = await night();
		const q = state.night.questions[0];
		if (q === undefined) throw new Error("no question");
		const after = answer(folder.log, q.proposal, "no");
		expect(after.night.proposals.find((p) => p.id === q.proposal)?.status).toBe("declined");
		expect(
			after.held.items.find((i) => i.declaration.id === `dec-${q.proposal}`)?.standing.applicability.live,
		).toBe(false);
		const again = answer(folder.log, q.proposal, "yes");
		expect(again.night.rejected.some((r) => r.because.includes("already answered"))).toBe(true);
		expect(again.held.items.filter((i) => i.declaration.binding)).toHaveLength(0);
	});

	it("the exchange mode writes prompts and reads answers back", async () => {
		const folder = scratchFolder();
		importHistory(folder.log, inventedEnvelope, { repo: inventedRepo(HARBOUR), label: "harbour" });
		const dir = join(folder.root, "exchange");
		const deps = { log: folder.log, envelope: () => inventedEnvelope, adapter: exchangeAdapter(dir, "any") };
		const answerer = recordedModel(folder.log);
		for (let round = 0; round < 10; round++) {
			const result = await sleep(deps, { window: 3 });
			if (result.kind === "morning") break;
			expect(result.kind).toBe("waiting");
			for (const name of readdirSync(dir).filter((n) => n.endsWith(".prompt.md"))) {
				const response = join(dir, name.replace(".prompt.md", ".response.md"));
				if (existsSync(response)) continue;
				const [night, stage, key] = name.split(".");
				const prompt = readFileSync(join(dir, name), "utf8");
				const shas = [...prompt.matchAll(/^commit ([0-9a-f]{10})/gm)].map((m) => m[1] ?? "");
				const all = fold(readLog(folder.log).lines).night.nights[0]?.commits ?? [];
				const about = JSON.stringify({ shas: shas.map((s) => all.find((f) => f.startsWith(s)) ?? s) });
				const stages = ["moments", "across", "retest-a", "retest-b", "check"] as const;
				const known = stages.find((candidate) => candidate === stage);
				if (known === undefined) continue;
				const reply = await answerer.ask({ night: night ?? "", stage: known, key: key ?? "", about, prompt });
				writeFileSync(response, reply?.response ?? "");
			}
		}
		const state = fold(readLog(folder.log).lines);
		expect(state.night.nights[0]?.ended).toBe(true);
		expect(state.night.proposals.length).toBeGreaterThan(0);
		const adapters = readLog(folder.log).lines.flatMap((l) =>
			"body" in l && l.body.kind === "model" ? [l.body.adapter] : [],
		);
		expect(new Set(adapters)).toEqual(new Set(["exchange"]));
	});

	it("checks a night against the history that came after it", async () => {
		const repo = inventedRepo([...HARBOUR, ...HARBOUR_LATER]);
		const folder = scratchFolder();
		importHistory(folder.log, inventedEnvelope, { repo, label: "harbour" });
		const model = recordedModel(folder.log, {
			check: (s) => (/cents/i.test(s) ? "borne-out" : /lantern code out/.test(s) ? "contradicted" : "silent"),
		});
		const deps = { log: folder.log, envelope: () => inventedEnvelope, adapter: model };
		await sleep(deps, { window: 3, until: "2031-01-31T00:00:00Z" });
		const before = fold(readLog(folder.log).lines);
		expect(before.night.nights[0]?.commits).toHaveLength(6);
		const result = await check(deps);
		expect(result.kind).toBe("checked");
		const state = fold(readLog(folder.log).lines);
		const verdictOf = (text: string) =>
			state.night.checks.find((c) =>
				state.night.proposals.find((p) => p.id === c.proposal)?.statement.includes(text),
			);
		expect(verdictOf("Write every amount in cents")?.verdict).toBe("borne-out");
		expect(verdictOf("Keep lantern code out")?.verdict).toBe("contradicted");
		expect(verdictOf("Keep lantern code out")?.quote?.text).toBe("Let harbour import the lantern palette");
	});

	it("only src/night calls a model", () => {
		const offenders = tsFilesUnder("src").filter(
			(file) =>
				!file.startsWith("src/night/") &&
				/MEMENTO_CLAUDE|--strict-mcp-config|\bspawn\(/.test(readSource(file)),
		);
		expect(offenders).toEqual([]);
		expect(codeOnly(readSource("src/night/model.ts"))).toContain("spawn(");
	});
});
