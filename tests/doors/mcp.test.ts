import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, describe, expect, it } from "vitest";
import { fold } from "../../src/core/fold.js";
import { gate } from "../../src/core/gate.js";
import { readLog } from "../../src/intake/log.js";
import { scratchFolder } from "../support/invented.js";
import { repoRoot } from "../support/source.js";

const open: Client[] = [];
afterEach(async () => {
	for (const client of open.splice(0)) await client.close();
});

async function connect() {
	const folder = scratchFolder();
	const client = new Client({ name: "invented-agent", version: "0" });
	await client.connect(
		new StdioClientTransport({
			command: "node",
			args: [join(repoRoot, "dist", "cli.js"), "mcp"],
			cwd: folder.root,
			stderr: "pipe",
		}),
	);
	open.push(client);
	const call = async (name: string, args: Record<string, unknown>) => {
		const result = await client.callTool({ name, arguments: args });
		const content = Array.isArray(result.content) ? result.content : [];
		const first: unknown = content[0];
		const text =
			typeof first === "object" && first !== null && "text" in first && typeof first.text === "string"
				? first.text
				: "";
		return { text, isError: result.isError === true };
	};
	return { folder, client, call };
}

const ada = (words: string) => ({ kind: "owner", owner: "Ada Quill", verbatim: words });
const decision = (statement: string, extra: Record<string, unknown> = {}) => ({
	statement,
	words: statement,
	move: { move: "new" },
	declaredBy: ada(statement),
	...extra,
});

describe("mcp", () => {
	it("lists the decision and walk tools with their occasions", async () => {
		const { client } = await connect();
		const { tools } = await client.listTools();
		expect(tools.map((t) => t.name)).toEqual([
			"where",
			"declare",
			"follow",
			"outcome",
			"start_walk",
			"climb",
			"walk_note",
			"connect_steps",
			"recall_walk",
		]);
		for (const tool of tools) expect(tool.description?.length ?? 0).toBeGreaterThan(40);
	});

	it("declare holds the owner's decision and where shows it", async () => {
		const { call } = await connect();
		const declared = await call(
			"declare",
			decision("Harbour code never imports lantern code", {
				scope: { kind: "node", anchor: { kind: "path", path: "src/harbour" } },
			}),
		);
		expect(declared.isError).toBe(false);
		expect(declared.text).toMatch(/^Declared dec-\d+: Harbour code never imports lantern code/);
		const where = await call("where", { anchor: "src/harbour/pier.ts" });
		expect(where.text).toContain("Harbour code never imports lantern code");
		expect(where.text).toContain("authority: owner-word");
		expect((await call("where", { anchor: "src/lanterns" })).text).toContain(
			"Held at src/lanterns and above it: 0.",
		);
	});

	it("follow shows typed relations with standing beside each", async () => {
		const { call } = await connect();
		const first = await call("declare", decision("Lanterns burn oil"));
		const id = /dec-\d+/.exec(first.text)?.[0] ?? "";
		const second = await call(
			"declare",
			decision("Lanterns burn wax", { move: { move: "replaces", target: id } }),
		);
		const newer = /dec-\d+/.exec(second.text)?.[0] ?? "";
		const followed = await call("follow", { from: newer });
		expect(followed.text).toContain(`replaces → ${id}`);
		expect(followed.text).toContain("applicability: taken out");
		expect(followed.text).toMatch(/Exits by family: .*episodic 1/);
	});

	it("outcome records the result and what the decision stood on", async () => {
		const { call, folder } = await connect();
		const id = /dec-\d+/.exec((await call("declare", decision("Ferries leave on the ebb"))).text)?.[0] ?? "";
		const recorded = await call("outcome", {
			declaration: id,
			result: "held",
			note: "left at 6",
			stoodOn: [id],
		});
		expect(recorded.text).toContain("effectiveness: held 1");
		const state = fold(readLog(folder.log).lines);
		expect(state.held.items.find((i) => i.declaration.id === id)?.standing.effectiveness.held).toBe(1);
	});

	it("declare refuses an agent's reading as the owner's word", async () => {
		const { call } = await connect();
		const noWords = await call("declare", {
			...decision("Bridges are blue"),
			declaredBy: { kind: "owner", owner: "Ada Quill", verbatim: "" },
		});
		expect(noWords.isError).toBe(true);
		const reading = await call("declare", {
			...decision("Bridges are blue"),
			declaredBy: { kind: "agent-reading", agent: "invented agent" },
		});
		expect(reading.text).toContain("shown, does not bind");
		const smuggled = await call("declare", {
			...decision("Bridges are blue"),
			binding: true,
			declaredBy: { kind: "agent-reading", agent: "x" },
		});
		expect(smuggled.isError).toBe(true);
	});

	it("already knew changes what where shows, never what the gate evaluates", async () => {
		const { call, folder } = await connect();
		const id = /dec-\d+/.exec((await call("declare", decision("Pier lights stay on"))).text)?.[0] ?? "";
		const action = { paths: ["src/pier.ts"], stamps: [] };
		const gateBefore = gate(fold(readLog(folder.log).lines).held, action).map((i) => i.declaration.id);
		expect((await call("where", { anchor: "src" })).text).toContain("- Pier lights stay on\n");
		await call("outcome", { declaration: id, result: "already-knew" });
		const where = await call("where", { anchor: "src" });
		expect(where.text).toContain(`Already known to you, listed only by name:\n- ${id}: Pier lights stay on`);
		expect(gate(fold(readLog(folder.log).lines).held, action).map((i) => i.declaration.id)).toEqual(
			gateBefore,
		);
	});

	it("every call and every answer is in intake", async () => {
		const { call, folder } = await connect();
		await call("where", { anchor: "src" });
		const bodies = readLog(folder.log).lines.flatMap((l) => ("body" in l ? [l.body.kind] : []));
		expect(bodies).toEqual(["tool-call", "output"]);
	});
});
