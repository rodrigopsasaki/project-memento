import { spawnSync } from "node:child_process";
// The command line. Every refusal is one sentence on stderr and a non-zero exit.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readDecisionRecords } from "../core/decision-record.js";
import { fold, type State } from "../core/fold.js";
import { stands } from "../core/held.js";
import { importDecisions } from "../folder/decisions.js";
import { applyInstall, describePlan, planInstall, uninstall } from "../folder/install.js";
import { folderAt } from "../folder/paths.js";
import { checkTwice, rebuild } from "../folder/state.js";
import { currentEnvelope } from "../intake/envelope.js";
import { append, IntakeRefusal, readLog, removeByHand, verifyChain } from "../intake/log.js";
import { exportTo, seal } from "../intake/seal.js";
import { Skeleton, spawnEnola } from "../skeleton/enola.js";
import { type HookEvent, runHook } from "./hooks.js";
import { serveStdio } from "./mcp.js";
import { Bars, describeTrial, HAND_MARK, TRIAL_BARS, trialOf } from "./report.js";
import { Store } from "./store.js";

type Command = (args: readonly string[]) => number;

function out(line: string): void {
	process.stdout.write(`${line}\n`);
}

function flag(args: readonly string[], name: string): string | undefined {
	const index = args.indexOf(name);
	return index === -1 ? undefined : args[index + 1];
}

function positional(args: readonly string[]): string[] {
	const found: string[] = [];
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === undefined) continue;
		if (arg.startsWith("--")) {
			if (!["--json", "--dry-run"].includes(arg)) i++;
			continue;
		}
		found.push(arg);
	}
	return found;
}

const folder = () => folderAt(process.cwd());

function heldLines(state: State): string[] {
	return state.held.items.map((item) => {
		const mark = stands(item) ? (item.declaration.binding ? "binds" : "shown") : "out  ";
		return `${mark}  ${item.declaration.id}  ${item.standing.authority}  ${item.declaration.body.statement}`;
	});
}

function heldJson(state: State, files: readonly string[]): string {
	const records = new Set(
		state.held.items
			.filter(stands)
			.map((item) => /^dec-(\d{4})/.exec(item.declaration.id)?.[1])
			.filter((n) => n !== undefined),
	);
	return JSON.stringify(
		{
			files: files.length,
			held: records.size,
			declarations: state.held.items.map((item) => ({
				id: item.declaration.id,
				statement: item.declaration.body.statement,
				binding: item.declaration.binding,
				authority: item.standing.authority,
				stands: stands(item),
			})),
		},
		null,
		2,
	);
}

const commands: Record<string, Command> = {
	mark: (args) => {
		const [text] = positional(args);
		const offered = flag(args, "--offered");
		if (text === undefined || (offered !== "yes" && offered !== "no")) {
			throw new IntakeRefusal(
				'mark takes the decision in quotes and --offered yes or no, as in: memento mark "harbour never imports lanterns" --offered no',
			);
		}
		const f = folder();
		append(f.log, currentEnvelope(f.root, f.config, "cli"), {
			kind: "owner-answer",
			offer: HAND_MARK,
			answer: JSON.stringify({ text, offered: offered === "yes" }),
		});
		out("Marked.");
		return 0;
	},
	bars: (args) => {
		const offered = Number(flag(args, "--offered"));
		const declines = Number(flag(args, "--declines"));
		const parsed = Bars.safeParse({ offeredShare: offered, maxDeclineShare: declines });
		if (!parsed.success)
			throw new IntakeRefusal(
				"bars takes --offered and --declines as shares between 0 and 1, as in: memento bars --offered 0.7 --declines 0.4",
			);
		const f = folder();
		append(f.log, currentEnvelope(f.root, f.config, "cli"), {
			kind: "owner-answer",
			offer: TRIAL_BARS,
			answer: JSON.stringify(parsed.data),
		});
		out(describeTrial(trialOf(readLog(f.log).lines)));
		return 0;
	},
	report: () => {
		out(describeTrial(trialOf(readLog(folder().log).lines)));
		return 0;
	},
	install: (args) => {
		const root = process.cwd();
		const cli = process.argv[1] ?? "memento";
		const plan = planInstall(root, cli, flag(args, "--enola"));
		if (!args.includes("--yes")) {
			out(describePlan(root, plan));
			return 0;
		}
		applyInstall(root, plan);
		out(
			plan.length === 0
				? "Nothing to change."
				: `Installed: ${plan.map((f) => f.path.slice(root.length + 1)).join(", ")}.`,
		);
		return 0;
	},
	uninstall: () => {
		const touched = uninstall(process.cwd());
		out(
			touched.length === 0
				? "Memento was not installed here."
				: `Removed what install added to ${touched.length} file(s).`,
		);
		return 0;
	},
	held: () => {
		for (const line of heldLines(fold(readLog(folder().log).lines, readDecisionRecords))) out(line);
		return 0;
	},
	import: (args) => {
		const [what, directory] = positional(args);
		if (what !== "decisions" || directory === undefined)
			throw new IntakeRefusal("import takes: decisions <dir>.");
		const result = importDecisions(folder(), directory, new Date().toISOString(), args.includes("--dry-run"));
		if (args.includes("--json")) out(heldJson(result.state, result.files));
		else for (const line of heldLines(result.state)) out(line);
		return 0;
	},
	rebuild: (args) => {
		const file = flag(args, "--check-twice");
		if (file !== undefined) {
			const result = checkTwice(readFileSync(file, "utf8"));
			out(`${result.identical ? "identical" : "different"} ${result.first.hash} ${result.second.hash}`);
			return result.identical ? 0 : 1;
		}
		out(rebuild(folder()).hash);
		return 0;
	},
	intake: (args) => {
		const [sub, ...rest] = args;
		const f = folder();
		switch (sub) {
			case "verify": {
				const read = readLog(f.log);
				const breaks = verifyChain(read.lines);
				for (const b of breaks) out(`record ${b.seq}: ${b.because}`);
				if (read.torn !== undefined) out(`line ${read.torn.lineNumber} is torn`);
				out(`${read.lines.length} records, ${breaks.length} breaks${read.torn ? ", torn tail" : ""}`);
				return breaks.length === 0 && read.torn === undefined ? 0 : 1;
			}
			case "seal": {
				const s = seal(f.log, f.seal);
				out(`sealed ${s.records} records at ${s.hash}`);
				return 0;
			}
			case "export": {
				const [destination] = positional(rest);
				if (destination === undefined) throw new IntakeRefusal("Name the directory to export to.");
				const s = exportTo(f.log, f.seal, destination);
				out(`exported ${s.records} records sealed at ${s.hash} to ${destination}`);
				return 0;
			}
			case "remove": {
				const [seqText] = positional(rest);
				const by = flag(rest, "--by");
				const because = flag(rest, "--because");
				const seq = Number(seqText);
				if (!Number.isInteger(seq) || by === undefined || because === undefined) {
					throw new IntakeRefusal("A removal names the record, --by who and --because why.");
				}
				removeByHand(f.log, seq, by, because);
				out(`record ${seq} removed by ${by}`);
				return 0;
			}
			default:
				throw new IntakeRefusal("intake takes verify, seal, export <dir> or remove <seq> --by --because.");
		}
	},
};

function hookCwd(payload: string): string | undefined {
	try {
		const value: unknown = JSON.parse(payload);
		if (typeof value === "object" && value !== null && "cwd" in value && typeof value.cwd === "string")
			return value.cwd;
	} catch {
		return undefined;
	}
	return undefined;
}

/** The working tree's changed files with their modification times, so an edit to an already changed file shows. */
function gitStatus(cwd: string): string {
	const result = spawnSync("git", ["status", "--porcelain", "-uall"], { cwd, encoding: "utf8" });
	if (result.status !== 0) return "";
	return result.stdout
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => {
			const path = line.slice(3).split(" -> ").at(-1) ?? "";
			try {
				return `${line}\t${statSync(join(cwd, path)).mtimeMs}`;
			} catch {
				return `${line}\tgone`;
			}
		})
		.join("\n");
}

function main(argv: readonly string[]): number {
	const [name, ...args] = argv;
	const command = name === undefined ? undefined : commands[name];
	if (command === undefined) {
		process.stderr.write(`memento: commands are ${[...Object.keys(commands), "mcp"].join(", ")}.\n`);
		return 2;
	}
	try {
		return command(args);
	} catch (error) {
		if (error instanceof IntakeRefusal) {
			process.stderr.write(`memento: ${error.message}\n`);
			return 1;
		}
		throw error;
	}
}

const argv = process.argv.slice(2);
const HOOK_EVENTS: readonly HookEvent[] = ["session-start", "stop", "session-end", "user-prompt-submit"];
const hookEvent = HOOK_EVENTS.find((event) => event === argv[1]);
if (argv[0] === "hook" && hookEvent !== undefined) {
	const payload = readFileSync(0, "utf8");
	const cwd = hookCwd(payload) ?? process.cwd();
	const f = folderAt(cwd);
	const envelope = () => currentEnvelope(f.root, f.config, "claude-code-hook");
	const said = runHook(hookEvent, payload, {
		folder: f,
		envelope,
		skeleton: () => new Skeleton(cwd, spawnEnola, (body) => append(f.log, envelope(), body)),
		changedFiles: () => gitStatus(cwd),
	});
	if (said !== "") process.stdout.write(`${said}\n`);
	process.exitCode = 0;
} else if (argv[0] === "mcp") {
	// Claude Code may start the server from any directory, so install names the repository with --root.
	const f = folderAt(flag(argv, "--root") ?? process.cwd());
	serveStdio(new Store(f, () => currentEnvelope(f.root, f.config, "claude-code-mcp"))).catch(
		(error: unknown) => {
			process.stderr.write(`memento mcp: ${error instanceof Error ? error.message : String(error)}\n`);
			process.exitCode = 1;
		},
	);
} else {
	process.exitCode = main(argv);
}
