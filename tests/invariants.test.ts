// One named test per invariant in AGENTS.md, on invented owners and invented facts.
import { cpSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalJson } from "../src/core/canonical.js";
import { fold } from "../src/core/fold.js";
import { gate } from "../src/core/gate.js";
import { stands } from "../src/core/held.js";
import { Anchor, Declaration, Standing } from "../src/core/records.js";
import { entryFor } from "../src/core/registry.js";
import { importDecisions } from "../src/folder/decisions.js";
import { checkTwice, stateOf } from "../src/folder/state.js";
import { readLog, removeByHand } from "../src/intake/log.js";
import { InventedLog, ownerSays } from "./support/intake.js";
import { scratchFolder } from "./support/invented.js";
import { ownerDecision } from "./support/records.js";
import { codeOnly, importSpecifiers, readSource, repoRoot, tsFilesUnder } from "./support/source.js";

const anywhere = { paths: ["src/lanterns/wick.ts"], stamps: [] };

function storyLog(): { log: InventedLog; rule: number; reading: number } {
	const log = new InventedLog();
	log.clock("2031-04-02T10:00:00.000Z");
	const rule = log.declare(ownerSays("Lanterns stay lit after dusk"));
	const reading = log.declare({
		statement: "Lanterns are probably oil-fed",
		words: "Lanterns are probably oil-fed",
		move: { move: "new" },
		declaredBy: { kind: "agent-reading", agent: "an invented agent" },
	});
	return { log, rule, reading };
}

describe("invariants", () => {
	it("1 inputs are canonical: rebuilding from intake gives identical state", () => {
		const { log } = storyLog();
		const result = checkTwice(log.text());
		expect(result.identical).toBe(true);
		expect(readdirSync(join(log.folder.root, ".memento", "intake"))).toEqual(["log.jsonl"]);
	});

	it("2 the core is pure: no disk, clock, process or network in src/core", () => {
		const forbidden =
			/\b(Date|process|fetch|setTimeout|setInterval|setImmediate|performance|require|globalThis|XMLHttpRequest|WebSocket)\b|Math\.random|crypto\./;
		const offenders = tsFilesUnder("src/core").flatMap((file) =>
			codeOnly(readSource(file))
				.split("\n")
				.flatMap((line, index) => (forbidden.test(line) ? [`${file}:${index + 1}`] : [])),
		);
		expect(offenders).toEqual([]);
		for (const file of tsFilesUnder("src/core")) {
			for (const specifier of importSpecifiers(readSource(file)))
				expect(specifier === "zod" || specifier.startsWith("./")).toBe(true);
		}
	});

	it("3 the store calls no model during a session: no model client is a dependency or an import", () => {
		const manifest: unknown = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
		const dependencies =
			typeof manifest === "object" && manifest !== null && "dependencies" in manifest
				? manifest.dependencies
				: {};
		const allowed = new Set(["zod", "@modelcontextprotocol/sdk"]);
		expect(Object.keys(dependencies ?? {}).filter((name) => !allowed.has(name))).toEqual([]);
		const model =
			/anthropic|openai|@google\/genai|generative-ai|ollama|langchain|mistral|cohere|ai-sdk|^ai$/i;
		const imports = tsFilesUnder("src").flatMap((file) =>
			importSpecifiers(readSource(file)).filter((s) => model.test(s)),
		);
		expect(imports).toEqual([]);
	});

	it("4 whose words are whose is a type", () => {
		const words = "  Ünïcode lanterns,\tkept exactly as said.  ";
		const log = new InventedLog();
		const id = log.declare(ownerSays(words));
		const held = fold(log.lines()).held.items.find((item) => item.declaration.id === `dec-${id}`);
		expect(held?.declaration.words).toBe(words);
		expect(held?.declaration.declaredBy).toEqual({ kind: "owner", owner: "Ada Quill", verbatim: words });
		expect(held?.standing.authority).toBe("owner-word");
		const { log: story, reading } = storyLog();
		const agent = fold(story.lines()).held.items.find((item) => item.declaration.id === `dec-${reading}`);
		expect(agent?.standing.authority).toBe("agent-reading");
		expect(agent?.declaration.binding).toBe(false);
	});

	it("5 nothing inferred binds without the owner's word", () => {
		const { log, rule, reading } = storyLog();
		const bound = gate(fold(log.lines()).held, anywhere).map((item) => item.declaration.id);
		expect(bound).toEqual([`dec-${rule}`]);
		expect(bound).not.toContain(`dec-${reading}`);
		const night = ownerDecision("dec-9", "Ferries sail at dawn", {
			declaredBy: { kind: "night-proposal", proposal: "prop-1" },
		});
		expect(Declaration.safeParse(night).success).toBe(false);
	});

	it("6 presentation and enforcement are independent", () => {
		const { log, rule } = storyLog();
		const before = canonicalJson(gate(fold(log.lines()).held, anywhere).map((item) => item.declaration));
		log.add({
			kind: "tool-call",
			tool: "outcome",
			args: JSON.stringify({ declaration: `dec-${rule}`, result: "already-knew" }),
		});
		log.add({ kind: "tool-call", tool: "where", args: '{"anchor":"src/lanterns"}' });
		const after = fold(log.lines());
		expect(
			after.held.items.find((item) => item.declaration.id === `dec-${rule}`)?.standing.effectiveness
				.alreadyKnew,
		).toBe(1);
		expect(canonicalJson(gate(after.held, anywhere).map((item) => item.declaration))).toBe(before);
	});

	it("7 navigation never alters what is held", () => {
		const { log } = storyLog();
		const before = canonicalJson(fold(log.lines()).held);
		for (let i = 0; i < 10; i++) {
			log.add({ kind: "tool-call", tool: i % 2 === 0 ? "follow" : "where", args: `{"from":"dec-${i}"}` });
		}
		const after = fold(log.lines());
		expect(after.navigation.walks).toBe(10);
		expect(canonicalJson(after.held)).toBe(before);
	});

	it("8 a record stands while one of its justifications has all its legs", () => {
		const log = new InventedLog();
		const a = log.add({ kind: "owner-answer", offer: "o-1", answer: "the tide chart says so" });
		const b = log.add({ kind: "owner-answer", offer: "o-2", answer: "the harbourmaster says so" });
		const id = log.declare(
			ownerSays("Boats leave on the ebb", {
				justifications: [[{ kind: "event", id: `ev-${a}` }], [{ kind: "event", id: `ev-${b}` }]],
			}),
		);
		const status = () =>
			fold(log.lines()).held.items.find((item) => item.declaration.id === `dec-${id}`)?.standing.evidence
				.status;
		expect(status()).toBe("whole");
		removeByHand(log.folder.log, a, "Ada Quill", "invented");
		expect(status()).toBe("look-again");
		removeByHand(log.folder.log, b, "Ada Quill", "invented");
		expect(status()).toBe("out");
	});

	it("9 standing has no combined score", () => {
		expect(Object.keys(Standing.shape).sort()).toEqual([
			"applicability",
			"authority",
			"effectiveness",
			"evidence",
		]);
		const offenders = tsFilesUnder("src/core").filter((file) =>
			/score|weight|rank/i.test(codeOnly(readSource(file))),
		);
		expect(offenders).toEqual([]);
	});

	it("10 structure is given, never learned: an anchor is an Enola stamp or a path", () => {
		expect(Anchor.options.map((option) => option.shape.kind.value)).toEqual(["stamp", "path"]);
		expect(entryFor("structural").writtenBy).toEqual(["enola"]);
	});

	it("11 use it on itself", () => {
		const scratch = scratchFolder();
		cpSync(join(repoRoot, "docs", "decisions"), join(scratch.root, "docs", "decisions"), { recursive: true });
		const records = readdirSync(join(scratch.root, "docs", "decisions")).filter((name) =>
			/^\d{4}-.+\.md$/.test(name),
		);
		expect(records.length).toBeGreaterThan(0);
		const imported = importDecisions(scratch, "docs/decisions", "2031-04-02T10:00:00.000Z", false);
		const heldNumbers = new Set(
			imported.state.held.items.filter(stands).map((item) => item.declaration.id.slice(4, 8)),
		);
		expect([...heldNumbers].sort()).toEqual(records.map((name) => name.slice(0, 4)).sort());
		const rebuilt = readFileSync(scratch.state, "utf8");
		expect(stateOf(readLog(scratch.log).lines).text).toBe(rebuilt);
	});
});
