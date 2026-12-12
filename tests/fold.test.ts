import { describe, expect, it } from "vitest";
import { canonicalJson } from "../src/core/canonical.js";
import { fold } from "../src/core/fold.js";
import type { HeldItem } from "../src/core/held.js";
import { removeByHand } from "../src/intake/log.js";
import { InventedLog, ownerSays } from "./support/intake.js";
import { seeded } from "./support/invented.js";

function item(items: readonly HeldItem[], id: string): HeldItem {
	const found = items.find((candidate) => candidate.declaration.id === id);
	if (found === undefined) throw new Error(`no held item ${id}`);
	return found;
}

describe("fold", () => {
	it("each move writes what plan 5.3 says", () => {
		const log = new InventedLog();
		log.clock("2031-04-02T10:00:00.000Z");
		const a = log.declare(ownerSays("Ferries carry at most forty"));
		const b = log.declare(
			ownerSays("Ferries carry at most fifty", { move: { move: "replaces", target: `dec-${a}` } }),
		);
		const c = log.declare(
			ownerSays("Ferries carry no limit", {
				move: { move: "overrules", target: `dec-${b}`, reason: "the new hulls" },
			}),
		);
		const d = log.declare(
			ownerSays("The night ferry carries twenty", { move: { move: "excepts", target: `dec-${c}` } }),
		);
		const e = log.declare(
			ownerSays("Pier lights: decide after the storm season", {
				move: { move: "defers", revisit: "after the storm season" },
			}),
		);
		const f = log.declare(
			ownerSays("The night ferry stops", { move: { move: "retires", target: `dec-${d}` } }),
		);
		const bad = log.declare(
			ownerSays("Ferries carry thirty", { move: { move: "replaces", target: `dec-${a}` } }),
		);

		const { held } = fold(log.lines());
		const live = (id: number) => item(held.items, `dec-${id}`).standing.applicability.live;
		expect([a, b, c, d, e, f].map(live)).toEqual([false, false, true, false, true, true]);
		const relations = held.edges.map((edge) => `${edge.from} ${edge.relation} ${edge.to}`);
		expect(relations).toContain(`dec-${b} replaces dec-${a}`);
		expect(relations).toContain(`dec-${c} overrules dec-${b}`);
		expect(relations).toContain(`dec-${d} excepts dec-${c}`);
		expect(relations).toContain(`dec-${e} owes revisit:after the storm season`);
		expect(held.edges.find((edge) => edge.relation === "overrules")?.note).toBe("the new hulls");
		expect(held.rejected).toEqual([{ intake: bad, because: `replaces names dec-${a}, which is not live` }]);
	});

	it("a record stands while one justification is whole", () => {
		const log = new InventedLog();
		const witness = log.add({ kind: "owner-answer", offer: "o-1", answer: "the bridge creaks" });
		const other = log.add({ kind: "owner-answer", offer: "o-2", answer: "the inspector said so" });
		const id = log.declare(
			ownerSays("The old bridge is closed to carts", {
				justifications: [[{ kind: "event", id: `ev-${witness}` }], [{ kind: "event", id: `ev-${other}` }]],
			}),
		);
		expect(item(fold(log.lines()).held.items, `dec-${id}`).standing.evidence.status).toBe("whole");
		removeByHand(log.folder.log, witness, "Ada Quill", "invented removal");
		const after = item(fold(log.lines()).held.items, `dec-${id}`);
		expect(after.standing.evidence).toEqual({ justifications: 2, whole: 1, status: "look-again" });
	});

	it("losing every justification takes a record out", () => {
		const log = new InventedLog();
		const witness = log.add({ kind: "owner-answer", offer: "o-1", answer: "the well is dry" });
		const id = log.declare(
			ownerSays("Draw water from the east well", {
				justifications: [[{ kind: "event", id: `ev-${witness}` }]],
			}),
		);
		const leaning = log.declare(
			ownerSays("Buckets go east", { justifications: [[{ kind: "declaration", id: `dec-${id}` }]] }),
		);
		removeByHand(log.folder.log, witness, "Ada Quill", "invented removal");
		const { held } = fold(log.lines());
		expect(item(held.items, `dec-${id}`).standing.evidence.status).toBe("out");
		expect(item(held.items, `dec-${leaning}`).standing.evidence.status).toBe("out");
	});

	it("support that only goes round in a circle does not stand", () => {
		const log = new InventedLog();
		const first = log.declare(
			ownerSays("Owls guard the barn", { justifications: [[{ kind: "declaration", id: "dec-1" }]] }),
		);
		const second = log.declare(
			ownerSays("The barn is guarded", { justifications: [[{ kind: "declaration", id: "dec-0" }]] }),
		);
		const { held } = fold(log.lines());
		expect(item(held.items, `dec-${first}`).standing.evidence.status).toBe("out");
		expect(item(held.items, `dec-${second}`).standing.evidence.status).toBe("out");
	});

	it("the same intake folds to the same state, byte for byte, on every run", { timeout: 20_000 }, () => {
		for (let seed = 1; seed <= 30; seed++) {
			const random = seeded(seed);
			const log = new InventedLog();
			const ids: number[] = [];
			for (let step = 0; step < 40; step++) {
				const roll = random();
				if (roll < 0.2) log.clock(new Date(Date.UTC(2031, 0, 1) + step * 60_000).toISOString());
				else if (roll < 0.5) {
					const target = ids[Math.floor(random() * ids.length)];
					const move =
						target === undefined || random() < 0.5
							? { move: "new" }
							: { move: random() < 0.5 ? "replaces" : "retires", target: `dec-${target}` };
					ids.push(log.declare(ownerSays(`Invented rule ${seed}-${step}`, { move })));
				} else if (roll < 0.7) log.add({ kind: "tool-call", tool: "follow", args: `{"from":"dec-${step}"}` });
				else if (roll < 0.85)
					log.add({ kind: "owner-answer", offer: `o-${step}`, answer: `answer ${random()}` });
				else log.add({ kind: "hook", hook: random() < 0.5 ? "session-start" : "session-end", payload: "{}" });
			}
			const lines = log.lines();
			const first = canonicalJson(fold(lines));
			expect(canonicalJson(fold(log.lines()))).toBe(first);
			expect(canonicalJson(fold(lines))).toBe(first);
		}
	});
});
