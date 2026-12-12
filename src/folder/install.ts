// Installing Memento into a repository for Claude Code: the hooks in .claude/settings.json, the MCP server in
// .mcp.json, and .memento/ and .enola/ in .gitignore. Install shows what it would write and writes only when
// told to. Uninstall removes exactly what install added: it restores a file it changed if nobody touched it
// since, and otherwise takes out only its own entries.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";

const MARK = "memento hook";
const HOOKS = [
	["SessionStart", "session-start"],
	["Stop", "stop"],
	["SessionEnd", "session-end"],
	["UserPromptSubmit", "user-prompt-submit"],
] as const;
const IGNORED = [".memento/", ".enola/"];

const Json = z.record(z.string(), z.unknown());
const HookGroup = z.looseObject({
	hooks: z.array(z.looseObject({ type: z.string(), command: z.string().optional() })),
});
const Installed = z.strictObject({
	files: z.array(z.strictObject({ path: z.string(), before: z.string().nullable(), after: z.string() })),
});

export interface PlannedFile {
	readonly path: string;
	readonly before: string | null;
	readonly after: string;
}

function read(path: string): string | null {
	return existsSync(path) ? readFileSync(path, "utf8") : null;
}

function object(text: string | null, path: string): Record<string, unknown> {
	if (text === null || text.trim() === "") return {};
	const parsed = Json.safeParse(JSON.parse(text));
	if (!parsed.success) throw new Error(`${path} is not a JSON object, so Memento will not touch it.`);
	return parsed.data;
}

function isOurs(command: string | undefined): boolean {
	return command?.includes(MARK) === true;
}

export function planInstall(root: string, cli: string, enola?: string, walkRoot?: string): PlannedFile[] {
	const quote = (s: string) => (/^[\w./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
	const shared = walkRoot === undefined ? undefined : resolve(root, walkRoot);
	const sharedHook = shared === undefined ? "" : ` --walk-root ${quote(shared)}`;
	const settingsPath = join(root, ".claude", "settings.json");
	const settingsBefore = read(settingsPath);
	const settings = object(settingsBefore, settingsPath);
	const hooks = Json.parse(settings.hooks ?? {});
	for (const [event, name] of HOOKS) {
		const groups = z.array(HookGroup).parse(hooks[event] ?? []);
		const kept = groups.filter((group) => !group.hooks.some((h) => isOurs(h.command)));
		const env = enola === undefined ? "" : `MEMENTO_ENOLA=${quote(enola)} `;
		kept.push({
			hooks: [
				{
					type: "command",
					command: `${env}node ${quote(cli)} hook ${name}${sharedHook} # ${MARK}`,
					timeout: 30,
				},
			],
		});
		hooks[event] = kept;
	}
	const mcpPath = join(root, ".mcp.json");
	const mcpBefore = read(mcpPath);
	const mcp = object(mcpBefore, mcpPath);
	const servers = Json.parse(mcp.mcpServers ?? {});
	servers.memento = {
		command: "node",
		args: [cli, "mcp", "--root", root, ...(shared ? ["--walk-root", shared] : [])],
		...(enola ? { env: { MEMENTO_ENOLA: enola } } : {}),
	};
	const ignorePath = join(root, ".gitignore");
	const ignoreBefore = read(ignorePath);
	const present = new Set((ignoreBefore ?? "").split("\n").map((l) => l.trim()));
	const missing = IGNORED.filter((line) => !present.has(line));
	const ignoreAfter =
		missing.length === 0
			? (ignoreBefore ?? "")
			: `${ignoreBefore ?? ""}${ignoreBefore && !ignoreBefore.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n`;
	return [
		{
			path: settingsPath,
			before: settingsBefore,
			after: `${JSON.stringify({ ...settings, hooks }, null, 2)}\n`,
		},
		{
			path: mcpPath,
			before: mcpBefore,
			after: `${JSON.stringify({ ...mcp, mcpServers: servers }, null, 2)}\n`,
		},
		{ path: ignorePath, before: ignoreBefore, after: ignoreAfter },
	].filter((file) => file.before !== file.after);
}

export function describePlan(root: string, plan: readonly PlannedFile[]): string {
	if (plan.length === 0) return "Memento is already installed here; nothing would change.";
	const lines = ["Memento would write:"];
	for (const file of plan) {
		lines.push(
			`\n--- ${file.path.slice(root.length + 1)} (${file.before === null ? "new file" : "changed"})`,
		);
		const before = new Set((file.before ?? "").split("\n"));
		for (const line of file.after.split("\n"))
			if (!before.has(line) && line.trim() !== "") lines.push(`+ ${line}`);
	}
	lines.push("\nRun again with --yes to write these files.");
	return lines.join("\n");
}

function recordPath(root: string): string {
	return join(root, ".memento", "installed.json");
}

export function applyInstall(root: string, plan: readonly PlannedFile[]): void {
	for (const file of plan) {
		mkdirSync(dirname(file.path), { recursive: true });
		writeFileSync(file.path, file.after);
	}
	const previous = existsSync(recordPath(root))
		? Installed.parse(JSON.parse(readFileSync(recordPath(root), "utf8"))).files
		: [];
	const files = [
		...previous.filter((p) => !plan.some((f) => f.path === p.path)),
		...plan.map((file) => {
			const old = previous.find((p) => p.path === file.path);
			if (!old) return file;
			const before =
				file.before === old.after
					? old.before
					: file.before === null
						? null
						: removeOurs(file.path, file.before);
			return { ...file, before };
		}),
	];
	mkdirSync(dirname(recordPath(root)), { recursive: true });
	writeFileSync(recordPath(root), `${JSON.stringify({ files }, null, 2)}\n`);
}

export function uninstall(root: string): string[] {
	if (!existsSync(recordPath(root))) return [];
	const { files } = Installed.parse(JSON.parse(readFileSync(recordPath(root), "utf8")));
	const touched: string[] = [];
	for (const file of files) {
		const now = read(file.path);
		if (now === null) continue;
		if (now === file.after) {
			if (file.before === null) rmSync(file.path);
			else writeFileSync(file.path, file.before);
		} else {
			writeFileSync(file.path, removeOurs(file.path, now));
		}
		touched.push(file.path);
	}
	rmSync(recordPath(root));
	return touched;
}

/** Take out only Memento's own entries from a file someone changed after install. */
function removeOurs(path: string, text: string): string {
	if (path.endsWith(".gitignore")) {
		return text
			.split("\n")
			.filter((line) => !IGNORED.includes(line.trim()))
			.join("\n");
	}
	const value = object(text, path);
	if (path.endsWith(".mcp.json")) {
		const servers = Json.parse(value.mcpServers ?? {});
		delete servers.memento;
		return `${JSON.stringify({ ...value, mcpServers: servers }, null, 2)}\n`;
	}
	const hooks = Json.parse(value.hooks ?? {});
	for (const [event] of HOOKS) {
		const groups = z.array(HookGroup).parse(hooks[event] ?? []);
		const kept = groups.filter((group) => !group.hooks.some((h) => isOurs(h.command)));
		if (kept.length === 0) delete hooks[event];
		else hooks[event] = kept;
	}
	return `${JSON.stringify({ ...value, hooks }, null, 2)}\n`;
}
