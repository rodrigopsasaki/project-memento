// The file door for decision records (plan 5.6): a landed Markdown record becomes a decision declaration. Its
// status line decides whose word it is. "Decided by Rodrigo" or "accepted by Rodrigo" is the owner's word
// through a landed file; a proposal is an agent's reading, shown and never binding. A record whose status
// mixes the two is split along its status line.
import type { FileDeclarationArgs, FileReader } from "./journal.js";
import type { Source } from "./records.js";

const RECORD_PATH = /(?:^|\/)decisions\/(\d{4})-[^/]+\.md$/;
const OWNER = "Rodrigo";

export interface ParsedRecord {
	readonly number: string;
	readonly title: string;
	readonly status: string;
	readonly sections: Readonly<Record<string, string>>;
}

export function isDecisionRecordPath(path: string): boolean {
	return RECORD_PATH.test(path);
}

export function parseDecisionRecord(path: string, contents: string): ParsedRecord | undefined {
	const number = RECORD_PATH.exec(path)?.[1];
	if (number === undefined) return undefined;
	const title = /^#\s+\d{4}\.\s+(.+)$/m.exec(contents)?.[1]?.trim();
	const status = /^\*\*Status:\*\*\s+(.+)$/m.exec(contents)?.[1]?.trim();
	if (title === undefined || status === undefined) return undefined;
	const sections: Record<string, string> = {};
	const parts = contents.split(/^##\s+/m).slice(1);
	for (const part of parts) {
		const newline = part.indexOf("\n");
		const heading = (newline === -1 ? part : part.slice(0, newline)).trim().toLowerCase();
		sections[heading] = (newline === -1 ? "" : part.slice(newline + 1)).trim();
	}
	return { number, title, status, sections };
}

type Clause = { readonly text: string; readonly owner: boolean };

function clauses(status: string): Clause[] {
	return status
		.split(/;\s*|\.\s+/)
		.map((text) => text.trim().replace(/\.$/, ""))
		.filter((text) => text !== "")
		.map((text) => ({
			text,
			owner: /\b(decided|accepted)\b/i.test(text) && text.includes(OWNER) && !/proposal|proposed/i.test(text),
		}));
}

export function declarationsFromRecord(
	path: string,
	contents: string,
	committedBy: string,
	commit: string,
): FileDeclarationArgs[] {
	const record = parseDecisionRecord(path, contents);
	if (record === undefined) return [];
	const words = record.sections.decision ?? record.title;
	const base = {
		words,
		move: { move: "new" } as const,
		touches: [],
		reason: record.sections.context ?? "",
		scope: { kind: "everywhere" } as const,
		anchors: [],
		justifications: [],
		retireWhen: record.sections["retire when"] ?? null,
	};
	const byOwner: Source = { kind: "file", path, author: OWNER, committedBy, commit };
	const byAgent: Source = { kind: "agent-reading", agent: `Claude, as recorded in ${path}` };
	const all = clauses(record.status);
	const owned = all.filter((clause) => clause.owner);
	const proposed = all.filter((clause) => !clause.owner);
	if (owned.length > 0 && proposed.length > 0) {
		return [
			{
				...base,
				key: record.number,
				statement: `${record.title} (${owned.map((c) => c.text).join("; ")})`,
				declaredBy: byOwner,
				binding: true,
			},
			{
				...base,
				key: `${record.number}-proposal`,
				statement: `${record.title} (${proposed.map((c) => c.text).join("; ")})`,
				declaredBy: byAgent,
				binding: false,
			},
		];
	}
	const binding = owned.length > 0;
	return [
		{
			...base,
			key: record.number,
			statement: record.title,
			declaredBy: binding ? byOwner : byAgent,
			binding,
		},
	];
}

export const readDecisionRecords: FileReader = (record) =>
	isDecisionRecordPath(record.body.path)
		? declarationsFromRecord(
				record.body.path,
				record.body.contents,
				record.body.committedBy,
				record.body.commit,
			)
		: [];
