import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyInstall, describePlan, planInstall, uninstall } from "../../src/folder/install.js";
import { scratchFolder } from "../support/invented.js";

const CLI = "/opt/invented/memento/dist/cli.js";

function repo(files: Record<string, string>) {
	const { root } = scratchFolder();
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(join(root, path, ".."), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return root;
}

const theirSettings = `${JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] }, model: "x" }, null, 2)}\n`;
const theirMcp = `{ "mcpServers": { "lighthouse": { "command": "lighthouse" } } }`;

describe("install", () => {
	it("shows what it would write and writes nothing without --yes", () => {
		const root = repo({ ".gitignore": "node_modules/\n" });
		const plan = planInstall(root, CLI);
		const said = describePlan(root, plan);
		expect(said).toContain(".claude/settings.json (new file)");
		expect(said).toContain("hook session-start # memento hook");
		expect(said).toContain("Run again with --yes");
		expect(existsSync(join(root, ".claude"))).toBe(false);
	});

	it("names Enola for the hooks when told where it is, and the repository for the server", () => {
		const root = repo({});
		const plan = planInstall(root, CLI, "/opt/invented/bin/enola");
		const settings = plan.find((f) => f.path.endsWith("settings.json"))?.after ?? "";
		expect(settings).toContain(
			"MEMENTO_ENOLA=/opt/invented/bin/enola node /opt/invented/memento/dist/cli.js hook stop",
		);
		const mcp = JSON.parse(plan.find((f) => f.path.endsWith(".mcp.json"))?.after ?? "{}");
		expect(mcp.mcpServers.memento.args).toEqual([CLI, "mcp", "--root", root]);
	});

	it("can add a shared walk directory to an existing install and restore the original config", () => {
		const root = repo({ ".mcp.json": theirMcp, ".claude/settings.json": theirSettings });
		applyInstall(root, planInstall(root, CLI));
		applyInstall(root, planInstall(root, CLI, undefined, "../shared walks"));
		const mcp = JSON.parse(readFileSync(join(root, ".mcp.json"), "utf8"));
		expect(mcp.mcpServers.memento.args).toContain("--walk-root");
		uninstall(root);
		expect(readFileSync(join(root, ".mcp.json"), "utf8")).toBe(theirMcp);
		expect(readFileSync(join(root, ".claude/settings.json"), "utf8")).toBe(theirSettings);
	});

	it("adds its hooks and server beside what is already there", () => {
		const root = repo({ ".claude/settings.json": theirSettings, ".mcp.json": theirMcp });
		applyInstall(root, planInstall(root, CLI));
		const settings = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));
		expect(settings.model).toBe("x");
		expect(settings.hooks.Stop).toHaveLength(2);
		expect(Object.keys(settings.hooks).sort()).toEqual([
			"SessionEnd",
			"SessionStart",
			"Stop",
			"UserPromptSubmit",
		]);
		const mcp = JSON.parse(readFileSync(join(root, ".mcp.json"), "utf8"));
		expect(Object.keys(mcp.mcpServers).sort()).toEqual(["lighthouse", "memento"]);
		expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe(".memento/\n.enola/\n");
		expect(planInstall(root, CLI)).toEqual([]);
	});

	it("uninstall leaves every file exactly as it was", () => {
		const before = { ".claude/settings.json": theirSettings, ".mcp.json": theirMcp, ".gitignore": "dist\n" };
		const root = repo(before);
		applyInstall(root, planInstall(root, CLI));
		uninstall(root);
		for (const [path, text] of Object.entries(before))
			expect(readFileSync(join(root, path), "utf8")).toBe(text);
		expect(existsSync(join(root, ".memento", "installed.json"))).toBe(false);
	});

	it("uninstall after the owner edited a file takes out only Memento's entries", () => {
		const root = repo({ ".claude/settings.json": theirSettings });
		applyInstall(root, planInstall(root, CLI));
		const path = join(root, ".claude", "settings.json");
		const edited = JSON.parse(readFileSync(path, "utf8"));
		edited.theme = "dark";
		writeFileSync(path, JSON.stringify(edited));
		uninstall(root);
		const after = JSON.parse(readFileSync(path, "utf8"));
		expect(after.theme).toBe("dark");
		expect(after.hooks).toEqual({ Stop: [{ hooks: [{ type: "command", command: "say done" }] }] });
		expect(existsSync(join(root, ".mcp.json"))).toBe(false);
	});
});
