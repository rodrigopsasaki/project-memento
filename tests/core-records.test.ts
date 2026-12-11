import { describe, expect, it } from "vitest";
import {
	Anchor,
	Declaration,
	Edge,
	Justification,
	Leg,
	Move,
	Outcome,
	Scope,
	Source,
	StampStatus,
	Standing,
} from "../src/core/records.js";
import { REGISTRY } from "../src/core/registry.js";
import { ownerDecision } from "./support/records.js";

describe("core records", () => {
	it("a justification with no legs cannot be constructed", () => {
		expect(Justification.safeParse({ legs: [] }).success).toBe(false);
		expect(Justification.safeParse({ legs: [{ kind: "event", id: "ev-3" }] }).success).toBe(true);
		expect(
			Declaration.safeParse(ownerDecision("dec-1", "Lanterns stay lit", { justifications: [] })).success,
		).toBe(false);
	});

	it("an agent's reading cannot carry binding authority", () => {
		const reading = ownerDecision("dec-2", "Bridges are painted blue", {
			declaredBy: { kind: "agent-reading", agent: "an invented agent" },
		});
		expect(Declaration.safeParse(reading).success).toBe(false);
		expect(Declaration.safeParse({ ...(reading as object), binding: false }).success).toBe(true);
	});

	it("a night proposal cannot carry binding authority", () => {
		const proposal = ownerDecision("dec-3", "Ferries leave at dawn", {
			declaredBy: { kind: "night-proposal", proposal: "prop-9" },
		});
		expect(Declaration.safeParse(proposal).success).toBe(false);
	});

	it("standing has no combined score", () => {
		const standing = {
			authority: "owner-word",
			evidence: { justifications: 1, whole: 1, status: "whole" },
			applicability: { scope: { kind: "everywhere" }, stampStatus: null, retireWhen: null, live: true },
			effectiveness: { held: 2, failed: 0, deviated: 0, alreadyKnew: 1 },
		};
		expect(Standing.safeParse(standing).success).toBe(true);
		expect(Standing.safeParse({ ...standing, score: 0.9 }).success).toBe(false);
		expect(Object.keys(Standing.shape).sort()).toEqual([
			"applicability",
			"authority",
			"effectiveness",
			"evidence",
		]);
	});

	it("every registry entry names who may write it", () => {
		expect(REGISTRY).toHaveLength(17);
		for (const entry of REGISTRY) expect(entry.writtenBy.length).toBeGreaterThan(0);
		expect(new Set(REGISTRY.map((entry) => entry.name)).size).toBe(17);
	});

	it("an owner decision with its envelope is accepted", () => {
		expect(Declaration.safeParse(ownerDecision("dec-4", "Kites fly on Sundays")).success).toBe(true);
	});

	it("stamp statuses are Enola's six", () => {
		expect(StampStatus.options).toEqual(["current", "rewritten", "moved", "present", "gone", "ambiguous"]);
	});

	describe("one rejected example per union", () => {
		const rejected: [string, { safeParse: (value: unknown) => { success: boolean } }, unknown][] = [
			["anchor", Anchor, { kind: "learned-cluster", members: [] }],
			["source", Source, { kind: "rumour", from: "someone" }],
			["leg", Leg, { kind: "hunch", id: "ev-1" }],
			["scope", Scope, { kind: "somewhere" }],
			["move", Move, { move: "overrules", target: "dec-1" }],
			["declaration", Declaration, { ...(ownerDecision("dec-5", "x") as object), form: "runbook" }],
			[
				"edge",
				Edge,
				{
					id: "edge-1",
					relation: "inspired",
					family: "causal",
					from: "a",
					to: "b",
					writtenBy: "door",
					legs: [],
					state: "live",
					note: null,
				},
			],
			[
				"outcome",
				Outcome,
				{ id: "out-1", declaration: "dec-1", episode: null, result: "maybe", note: "", stoodOn: [] },
			],
		];
		for (const [name, schema, value] of rejected) {
			it(`a malformed ${name} is refused`, () => {
				expect(schema.safeParse(value).success).toBe(false);
			});
		}
	});
});
