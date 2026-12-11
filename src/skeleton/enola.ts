// The one place Enola is called (decision 0004). Enola is an external binary pinned by version. Every output is
// written to intake verbatim before it is parsed, and every parsed row goes through a guard.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { IntakeBody } from "../core/intake.js";
import type { Anchor, StampStatus } from "../core/records.js";

export const PINNED_ENOLA = "0.5.7";

export interface RunResult {
	readonly exit: number;
	readonly stdout: string;
	readonly stderr: string;
}

/** How Enola is run. The real one spawns the binary; tests hand in recorded outputs. */
export type EnolaRunner = (args: readonly string[], cwd: string) => RunResult;

/** Where every Enola output goes before anything reads it. */
export type Recorder = (body: IntakeBody) => void;

export class SkeletonRefusal extends Error {
	override readonly name = "SkeletonRefusal";
}

export const spawnEnola: EnolaRunner = (args, cwd) => {
	const binary = process.env.MEMENTO_ENOLA ?? "enola";
	const result = spawnSync(binary, [...args], { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
	if (result.error !== undefined)
		throw new SkeletonRefusal(`Enola could not be started (${binary}): ${result.error.message}.`);
	return { exit: result.status ?? 2, stdout: result.stdout, stderr: result.stderr };
};

const EnolaSymbol = z.looseObject({
	id: z.string().min(1),
	name: z.string().min(1),
	symbol_kind: z.string().min(1),
	file: z.string().optional(),
	line: z.int().optional(),
	end_line: z.int().optional(),
	body_hash: z.string().optional(),
	inner_hash: z.string().optional(),
	cited_hash: z.string().optional(),
});
type EnolaSymbol = z.infer<typeof EnolaSymbol>;

const NamesOutput = z.looseObject({
	names: z.array(z.looseObject({ name: z.string(), match: z.string(), symbols: z.array(EnolaSymbol) })),
});

const StampsOutput = z.looseObject({
	stamps: z.array(
		z.looseObject({
			stamp: z.looseObject({ id: z.string(), body_hash: z.string().optional(), name: z.string() }),
			status: z.enum(["current", "rewritten", "moved", "present", "gone", "ambiguous"]),
			symbol: EnolaSymbol.optional(),
			candidates: z.array(EnolaSymbol).optional(),
		}),
	),
});

const EnolaEdge = z.looseObject({ source: z.string(), kind: z.string(), target: z.string() });
const CheckOutput = z.looseObject({
	status: z.string(),
	diff: z
		.looseObject({
			edges_added: z.array(EnolaEdge).default([]),
			edges_removed: z.array(EnolaEdge).default([]),
		})
		.optional(),
});

const FactLine = z.looseObject({
	kind: z.literal("symbol"),
	id: z.string(),
	name: z.string(),
	file: z.string().optional(),
	line: z.int().optional(),
	end_line: z.int().optional(),
	props: z.looseObject({
		symbol_kind: z.string(),
		body_hash: z.string().optional(),
		inner_hash: z.string().optional(),
	}),
});

export type Stamp = Extract<Anchor, { kind: "stamp" }>;
type StampResult = z.infer<typeof StampsOutput>["stamps"][number];

/** What to do with a record whose stamp came back with a status (plan 7.2). */
export type StampAction =
	| { readonly action: "use"; readonly stamp: Stamp }
	| { readonly action: "look-again"; readonly stamp: Stamp }
	| { readonly action: "replace-stamp"; readonly from: Stamp; readonly to: Stamp }
	| { readonly action: "ask"; readonly stamp: Stamp }
	| { readonly action: "show-candidates"; readonly stamp: Stamp; readonly candidates: readonly Stamp[] };

export interface StructureChange {
	readonly added: readonly { source: string; kind: string; target: string }[];
	readonly removed: readonly { source: string; kind: string; target: string }[];
}

function toStamp(symbol: EnolaSymbol, status: StampStatus | undefined): Stamp {
	return {
		kind: "stamp",
		id: symbol.id,
		name: symbol.name,
		symbolKind: symbol.symbol_kind,
		...(symbol.body_hash === undefined ? {} : { bodyHash: symbol.body_hash }),
		...(symbol.inner_hash === undefined ? {} : { innerHash: symbol.inner_hash }),
		...(symbol.cited_hash === undefined ? {} : { declarationHash: symbol.cited_hash }),
		...(symbol.line === undefined || symbol.end_line === undefined
			? {}
			: { lines: [symbol.line, symbol.end_line] }),
		...(status === undefined ? {} : { status }),
	};
}

function parseJson<T>(schema: z.ZodType<T>, text: string, what: string): T {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw new SkeletonRefusal(`Enola's ${what} output is not JSON.`);
	}
	const parsed = schema.safeParse(value);
	if (!parsed.success)
		throw new SkeletonRefusal(
			`Enola's ${what} output has an unexpected shape: ${parsed.error.issues[0]?.message}.`,
		);
	return parsed.data;
}

export class Skeleton {
	constructor(
		private readonly root: string,
		private readonly run: EnolaRunner,
		private readonly record: Recorder,
		private readonly readText: (path: string) => string = (path) => readFileSync(path, "utf8"),
	) {}

	/** Run Enola and write its output to intake before anything reads it. */
	private call(args: readonly string[]): RunResult {
		const result = this.run(args, this.root);
		this.record({
			kind: "enola",
			command: ["enola", ...args].join(" "),
			exit: result.exit,
			stdout: result.stdout,
			stderr: result.stderr,
		});
		return result;
	}

	/** Refuse to go on with any Enola other than the pinned one. */
	version(): string {
		const out = this.call(["--version"]);
		const found = /enola version (\S+)/.exec(`${out.stdout}\n${out.stderr}`)?.[1];
		if (found !== PINNED_ENOLA) {
			throw new SkeletonRefusal(
				`Memento is pinned to Enola ${PINNED_ENOLA} and found ${found ?? "no version"}.`,
			);
		}
		return found;
	}

	/** Take stamps for symbols by name. */
	stampNames(names: readonly string[]): Stamp[] {
		const out = this.call(["locate", "--names", names.join(","), "--json", "."]);
		if (out.exit !== 0) throw new SkeletonRefusal(`enola locate could not run: ${out.stderr.trim()}`);
		return parseJson(NamesOutput, out.stdout, "locate").names.flatMap((n) =>
			n.symbols.map((s) => toStamp(s, "current")),
		);
	}

	/** Check stamps against the working tree and say what to do with each. */
	checkStamps(
		stamps: readonly Stamp[],
		scratch: string = mkdtempSync(join(tmpdir(), "memento-stamps-")),
	): StampAction[] {
		const file = join(scratch, "stamps.jsonl");
		writeFileSync(
			file,
			stamps.map((s) => JSON.stringify({ id: s.id, body_hash: s.bodyHash ?? "", name: s.name })).join("\n"),
		);
		const out = this.call(["locate", "--stamps", file, "--json", "."]);
		if (out.exit !== 0) throw new SkeletonRefusal(`enola locate could not run: ${out.stderr.trim()}`);
		const results = parseJson(StampsOutput, out.stdout, "locate --stamps").stamps;
		const facts = (): readonly Stamp[] => {
			cached ??= this.snapshotSymbols();
			return cached;
		};
		let cached: readonly Stamp[] | undefined;
		return results.map((result, index) => {
			const kept = stamps.find((s) => s.id === result.stamp.id) ?? stamps[index];
			if (kept === undefined) throw new SkeletonRefusal("Enola answered for a stamp it was not given.");
			return this.actionFor(result, kept, facts);
		});
	}

	private actionFor(result: StampResult, kept: Stamp, facts: () => readonly Stamp[]): StampAction {
		switch (result.status) {
			case "current":
			case "present":
				return { action: "use", stamp: { ...kept, status: result.status } };
			case "rewritten":
				return { action: "look-again", stamp: { ...kept, status: "rewritten" } };
			case "moved":
				return result.symbol === undefined
					? { action: "ask", stamp: { ...kept, status: "moved" } }
					: { action: "replace-stamp", from: kept, to: toStamp(result.symbol, "moved") };
			case "ambiguous":
				return {
					action: "show-candidates",
					stamp: { ...kept, status: "ambiguous" },
					candidates: (result.candidates ?? []).map((c) => toStamp(c, undefined)),
				};
			case "gone": {
				// Decision 0004: a stamp that comes back gone is tried against the inner hash before anyone is asked.
				const match =
					kept.innerHash === undefined ? [] : facts().filter((f) => f.innerHash === kept.innerHash);
				const [only] = match;
				if (match.length === 1 && only !== undefined)
					return { action: "replace-stamp", from: kept, to: { ...only, status: "moved" } };
				return { action: "ask", stamp: { ...kept, status: "gone" } };
			}
		}
	}

	/** Every symbol in a fresh snapshot, read from Enola's facts file through intake. */
	private snapshotSymbols(): Stamp[] {
		const generated = this.call(["--generate", "."]);
		if (generated.exit !== 0) return [];
		const path = join(".enola", "facts.jsonl");
		const contents = this.readText(join(this.root, path));
		this.record({ kind: "file", path, committedBy: "enola", commit: "none", contents });
		return parseFacts(contents);
	}

	pin(): void {
		const out = this.call(["baseline", "pin", "."]);
		if (out.exit !== 0) throw new SkeletonRefusal(`enola baseline pin failed: ${out.stderr.trim()}`);
	}

	/** Structural change since the pin. Exit 2 is an error and exit 3 a refusal to compare; both are said. */
	changeCheck(): StructureChange {
		const out = this.call(["check", "--json", "."]);
		if (out.exit === 2) throw new SkeletonRefusal(`enola check could not run: ${out.stderr.trim()}`);
		if (out.exit === 3) throw new SkeletonRefusal("enola check declined: the baseline is not comparable.");
		const parsed = parseJson(CheckOutput, out.stdout, "check");
		return { added: parsed.diff?.edges_added ?? [], removed: parsed.diff?.edges_removed ?? [] };
	}
}

export function parseFacts(text: string): Stamp[] {
	return text
		.split("\n")
		.filter((line) => line.trim() !== "")
		.flatMap((line) => {
			let value: unknown;
			try {
				value = JSON.parse(line);
			} catch {
				return [];
			}
			const parsed = FactLine.safeParse(value);
			if (!parsed.success) return [];
			const f = parsed.data;
			return [
				toStamp(
					{
						id: f.id,
						name: f.name,
						symbol_kind: f.props.symbol_kind,
						...(f.file === undefined ? {} : { file: f.file }),
						...(f.line === undefined ? {} : { line: f.line }),
						...(f.end_line === undefined ? {} : { end_line: f.end_line }),
						...(f.props.body_hash === undefined ? {} : { body_hash: f.props.body_hash }),
						...(f.props.inner_hash === undefined ? {} : { inner_hash: f.props.inner_hash }),
					},
					undefined,
				),
			];
		});
}
