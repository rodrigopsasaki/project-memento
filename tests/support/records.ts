// Builders for invented records.
import type { Declaration } from "../../src/core/records.js";

export function ownerDecision(id: string, statement: string, overrides: Partial<Declaration> = {}): unknown {
	return {
		id,
		form: "decision",
		words: statement,
		when: "2031-04-02T10:00:00.000Z",
		episode: "ep-1",
		anchors: [],
		scope: { kind: "everywhere" },
		justifications: [{ legs: [{ kind: "event", id: "ev-1" }] }],
		retireWhen: null,
		body: { statement, move: { move: "new" }, touches: [], reason: "" },
		binding: true,
		declaredBy: { kind: "owner", owner: "Ada Quill", verbatim: statement },
		...overrides,
	};
}
