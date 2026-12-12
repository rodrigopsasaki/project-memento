// A stdio MCP server with decision and walk tools. The raw arguments of every call go to intake before anything validates
// them, which is why this uses the low-level server rather than registered tools that validate first.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { DeclareArgs, OutcomeArgs } from "../core/journal.js";
import { WalkTools } from "../core/walks.js";
import { MEMENTO_VERSION } from "../version.js";
import { OCCASIONS } from "./occasions.js";
import { FollowArgs, type Store, WhereArgs } from "./store.js";

const decisionTools = [
	{ name: "where", schema: WhereArgs },
	{ name: "declare", schema: DeclareArgs },
	{ name: "follow", schema: FollowArgs },
	{ name: "outcome", schema: OutcomeArgs },
] as const;

export function listTools() {
	return [
		...decisionTools.map((t) => ({
			name: t.name,
			description: OCCASIONS[t.name] ?? t.name,
			inputSchema: inputSchemaOf(t.schema),
		})),
		...Object.entries(WalkTools).map(([name, schema]) => ({
			name,
			description: OCCASIONS[name] ?? name,
			inputSchema: inputSchemaOf(schema),
		})),
	];
}

export function mementoServer(store: Pick<Store, "call">): Server {
	const server = new Server({ name: "memento", version: MEMENTO_VERSION }, { capabilities: { tools: {} } });
	server.setRequestHandler(ListToolsRequestSchema, () => ({
		tools: listTools(),
	}));
	server.setRequestHandler(CallToolRequestSchema, (request) => {
		const answer = store.call(request.params.name, request.params.arguments ?? {});
		return { content: [{ type: "text", text: answer.text }], isError: !answer.ok };
	});
	return server;
}

function inputSchemaOf(schema: z.ZodType): { type: "object"; [key: string]: unknown } {
	const json: Record<string, unknown> = z.toJSONSchema(schema, { io: "input" });
	return { ...json, type: "object" };
}

export async function serveStdio(store: Pick<Store, "call">): Promise<void> {
	await mementoServer(store).connect(new StdioServerTransport());
}
