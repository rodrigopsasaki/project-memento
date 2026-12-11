// Builds invented intake in memory, through the real append, so tests read logs exactly as written.
import { readFileSync } from "node:fs";
import type { IntakeBody } from "../../src/core/intake.js";
import { append, parseLog } from "../../src/intake/log.js";
import { inventedEnvelope, scratchFolder } from "./invented.js";

export class InventedLog {
	readonly folder = scratchFolder();

	add(body: IntakeBody): number {
		return append(this.folder.log, inventedEnvelope, body).seq;
	}

	clock(iso: string): number {
		return this.add({ kind: "clock", iso });
	}

	declare(args: Record<string, unknown>): number {
		return this.add({ kind: "tool-call", tool: "declare", args: JSON.stringify(args) });
	}

	text(): string {
		return readFileSync(this.folder.log, "utf8");
	}

	lines() {
		return parseLog(this.text()).lines;
	}
}

export const ADA = { kind: "owner", owner: "Ada Quill", verbatim: "" } as const;

export function ownerSays(statement: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		statement,
		words: statement,
		move: { move: "new" },
		declaredBy: { ...ADA, verbatim: statement },
		...extra,
	};
}
