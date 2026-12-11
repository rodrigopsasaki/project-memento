// The envelope every intake record carries: the Memento version, the configuration, the repository commit, the
// host and the agent's model (decision 0003).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import type { Envelope } from "../core/intake.js";
import { MEMENTO_VERSION } from "../version.js";
import { sha256 } from "./log.js";

export function currentEnvelope(root: string, configPath: string, host: string): Envelope {
	return {
		memento: MEMENTO_VERSION,
		config: existsSync(configPath) ? sha256(readFileSync(configPath, "utf8")) : "none",
		commit: gitCommit(root),
		host,
		model: process.env.MEMENTO_AGENT_MODEL ?? "none",
	};
}

function gitCommit(root: string): string {
	try {
		const out = execFileSync("git", ["rev-parse", "HEAD"], {
			cwd: root,
			stdio: ["ignore", "pipe", "ignore"],
		});
		return out.toString("utf8").trim();
	} catch {
		return "none";
	}
}
