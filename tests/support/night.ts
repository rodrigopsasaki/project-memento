// A recorded model for the night: it answers each request from the invented commits it was shown, the way a model
// would, so tests can drive whole nights without calling one.
import { foldJournal } from "../../src/core/journal.js";
import type { Request } from "../../src/core/night.js";
import { readLog } from "../../src/intake/log.js";
import type { ModelAdapter, Reply } from "../../src/night/model.js";

export interface Script {
	readonly badQuote?: boolean;
	readonly acrossInOneWindow?: boolean;
	/** Statements containing this get "no" from the second wording. */
	readonly deniedByB?: string;
	readonly perWindow?: number;
	readonly check?: (statement: string) => "borne-out" | "contradicted" | "silent";
}

export function recordedModel(log: string, script: Script = {}): ModelAdapter & { calls: Request[] } {
	const calls: Request[] = [];
	const answer = (request: Request): string => {
		const commits = foldJournal(readLog(log).lines).commits.map((c) => c.commit);
		const message = (sha: string) => commits.find((c) => c.sha === sha)?.message ?? "";
		const subject = (sha: string) => message(sha).split("\n")[0] ?? "";
		const about = JSON.parse(request.about);
		const statements = new Map<string, { statement: string; legs: string[] }>();
		for (const block of request.prompt.split("### ").slice(1)) {
			const id = block.split("\n")[0]?.trim() ?? "";
			const statement = /Claim: (.*)/.exec(block)?.[1] ?? "";
			const legs = [...block.matchAll(/^commit ([0-9a-f]{10})/gm)].map((m) => m[1] ?? "");
			statements.set(id, { statement, legs });
		}
		switch (request.stage) {
			case "walks":
				return JSON.stringify({ hints: [] });
			case "moments": {
				const shas: string[] = about.shas;
				const proposals = shas.flatMap((sha) =>
					Array.from({ length: script.perWindow ?? 1 }, (_, i) => ({
						statement: `Settled${i > 0 ? ` (${i})` : ""}: ${subject(sha)}`,
						kind: "declaration",
						why: "the commit says so",
						legs: [sha.slice(0, 10)],
						quotes: [{ sha: sha.slice(0, 10), text: script.badQuote ? "words nobody wrote" : subject(sha) }],
					})),
				);
				return `Here you are:\n\`\`\`json\n${JSON.stringify({ proposals })}\n\`\`\``;
			}
			case "across": {
				const cents = commits.filter((c) => /cents/i.test(c.message)).map((c) => c.sha);
				const legs = script.acrossInOneWindow ? cents.slice(0, 1) : cents.slice(0, 2);
				return JSON.stringify({
					proposals: [
						{
							statement: "Every amount is kept in cents, in harbour and lantern alike.",
							kind: "lift",
							why: "the same rule twice",
							legs: legs.map((s) => s.slice(0, 10)),
							quotes: [{ sha: (legs[0] ?? "").slice(0, 10), text: subject(legs[0] ?? "") }],
						},
					],
				});
			}
			case "retest-a":
			case "retest-b": {
				const answers = [...statements].map(([id, { statement, legs }]) => {
					const no =
						request.stage === "retest-b" &&
						script.deniedByB !== undefined &&
						statement.includes(script.deniedByB);
					const full = commits.find((c) => c.sha.startsWith(legs[0] ?? "-"))?.sha ?? "";
					return no
						? { id, verdict: "no", quote: null }
						: { id, verdict: "yes", quote: { sha: full.slice(0, 10), text: subject(full) } };
				});
				return JSON.stringify({ answers });
			}
			case "check": {
				const answers = [...statements].map(([id, { statement, legs }]) => {
					const verdict = script.check?.(statement) ?? "silent";
					const full = commits.find((c) => c.sha.startsWith(legs[0] ?? "-"))?.sha ?? "";
					return {
						id,
						verdict,
						quote: verdict === "silent" ? null : { sha: full.slice(0, 10), text: subject(full) },
					};
				});
				return JSON.stringify({ answers });
			}
		}
	};
	return {
		name: "recorded",
		model: "recorded",
		calls,
		ask: async (request): Promise<Reply> => {
			calls.push(request);
			return { exit: 0, response: answer(request), stderr: "" };
		},
	};
}
