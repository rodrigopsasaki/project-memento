import { describe, expect, it } from "vitest";
import { declarationsFromRecord } from "../src/core/decision-record.js";
import { fold } from "../src/core/fold.js";
import { InventedLog } from "./support/intake.js";

const record = (status: string, decision = "Lanterns stay lit after dusk.") =>
	`# 0042. Lanterns at dusk\n\n**Status:** ${status}\n\n## Context\n\nThe harbour is dark.\n\n## Decision\n\n${decision}\n\n## Retire when\n\nThe harbour gets street lights.\n`;

describe("decision records as declarations", () => {
	it("a record Rodrigo decided binds as a landed file", () => {
		const [only, ...rest] = declarationsFromRecord(
			"docs/decisions/0042-lanterns.md",
			record("Decided by Rodrigo, 2 Apr 2031"),
			"Ada Quill",
			"abc1234",
		);
		expect(rest).toEqual([]);
		expect(only).toMatchObject({
			key: "0042",
			binding: true,
			words: "Lanterns stay lit after dusk.",
			retireWhen: "The harbour gets street lights.",
			declaredBy: { kind: "file", author: "Rodrigo", committedBy: "Ada Quill" },
		});
	});

	it("a proposal is an agent's reading and never binds", () => {
		const [only] = declarationsFromRecord(
			"docs/decisions/0042-lanterns.md",
			record("Proposed by Claude. Awaiting Rodrigo's word"),
			"Ada Quill",
			"none",
		);
		expect(only).toMatchObject({ binding: false, declaredBy: { kind: "agent-reading" } });
	});

	it("a mixed status is split along its status line", () => {
		const parts = declarationsFromRecord(
			"docs/decisions/0042-lanterns.md",
			record("Oil accepted by Rodrigo, 2 Apr 2031. Wick is Claude's proposal"),
			"Ada Quill",
			"none",
		);
		expect(parts.map((p) => [p.key, p.binding])).toEqual([
			["0042", true],
			["0042-proposal", false],
		]);
	});

	it("a file that is not a decision record is not read as one", () => {
		expect(
			declarationsFromRecord(
				"docs/notes/0042-lanterns.md",
				record("Decided by Rodrigo"),
				"Ada Quill",
				"none",
			),
		).toEqual([]);
	});

	it("reading a record again in the same words holds it once; in new words the new version replaces it", () => {
		const log = new InventedLog();
		const land = (contents: string) =>
			log.add({
				kind: "file",
				path: "docs/decisions/0042-lanterns.md",
				committedBy: "Ada Quill",
				commit: "none",
				contents,
			});
		land(record("Decided by Rodrigo"));
		land(record("Decided by Rodrigo"));
		expect(fold(log.lines()).held.items).toHaveLength(1);
		const changed = land(record("Decided by Rodrigo", "Lanterns stay lit until the last ferry."));
		const { held } = fold(log.lines());
		expect(held.items.map((i) => [i.declaration.id, i.standing.applicability.live])).toEqual([
			["dec-0042", false],
			[`dec-0042.r${changed}`, true],
		]);
		expect(held.edges.some((e) => e.relation === "replaces" && e.to === "dec-0042")).toBe(true);
	});
});
