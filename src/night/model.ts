// The one place Memento calls a model (invariant 3: only the night does). Two ways to reach one:
//
// - claude: the Claude Code command line on the owner's machine, `claude -p`, run from an empty folder with no
//   tools and no MCP servers, so nothing of the repository's settings, and no Memento hook, runs inside the night.
// - exchange: each prompt is written to a folder as a file, and the answer is read back from a file beside it. Any
//   model, or a person, can answer. The night stops where answers are missing and goes on when run again.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Request } from "../core/night.js";

export interface Reply {
	readonly exit: number;
	readonly response: string;
	readonly stderr: string;
}

export interface ModelAdapter {
	readonly name: string;
	readonly model: string;
	/** The reply, or undefined when it is not there yet (the exchange is waiting for it). */
	ask(request: Request): Promise<Reply | undefined>;
}

export class ModelRefusal extends Error {
	override readonly name = "ModelRefusal";
}

export function claudeAdapter(model: string, binary = process.env.MEMENTO_CLAUDE ?? "claude"): ModelAdapter {
	return {
		name: "claude-cli",
		model,
		ask: (request) =>
			new Promise((done, fail) => {
				const cwd = mkdtempSync(join(tmpdir(), "memento-night-"));
				const child = spawn(
					binary,
					[
						"-p",
						"--model",
						model,
						"--output-format",
						"text",
						"--tools",
						"",
						"--strict-mcp-config",
						"--no-session-persistence",
					],
					{ cwd, env: { ...process.env, MEMENTO_IN_NIGHT: "1" }, stdio: ["pipe", "pipe", "pipe"] },
				);
				let stdout = "";
				let stderr = "";
				child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
					stdout += chunk;
				});
				child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
					stderr += chunk;
				});
				child.on("error", (error) => {
					rmSync(cwd, { recursive: true, force: true });
					fail(new ModelRefusal(`The model could not be reached through ${binary}: ${error.message}.`));
				});
				child.on("close", (code) => {
					rmSync(cwd, { recursive: true, force: true });
					done({ exit: code ?? 1, response: stdout, stderr });
				});
				child.stdin.end(request.prompt);
			}),
	};
}

export function exchangeFile(dir: string, request: Request, part: "prompt" | "response"): string {
	return join(dir, `${request.night}.${request.stage}.${request.key}.${part}.md`);
}

export function exchangeAdapter(dir: string, model: string): ModelAdapter {
	return {
		name: "exchange",
		model,
		ask: async (request) => {
			mkdirSync(dir, { recursive: true });
			const answer = exchangeFile(dir, request, "response");
			if (existsSync(answer)) return { exit: 0, response: readFileSync(answer, "utf8"), stderr: "" };
			writeFileSync(exchangeFile(dir, request, "prompt"), request.prompt);
			return undefined;
		},
	};
}
