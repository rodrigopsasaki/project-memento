// A stdio MCP server with four tools. The raw arguments of every call go to intake before anything validates
// them, which is why this uses the low-level server rather than registered tools that validate first.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { DeclareArgs, OutcomeArgs } from "../core/journal.js";
import { MEMENTO_VERSION } from "../version.js";
import { OCCASIONS } from "./occasions.js";
import { FollowArgs, type Store, WhereArgs } from "./store.js";

const TOOLS = [
	{ name: "where", schema: WhereArgs },
	{ name: "declare", schema: DeclareArgs },
	{ name: "follow", schema: FollowArgs },
	{ name: "outcome", schema: OutcomeArgs },
] as const;

export function mementoServer(store: Store): Server {
	const server = new Server({ name: "memento", version: MEMENTO_VERSION }, { capabilities: { tools: {} } });
	server.setRequestHandler(ListToolsRequestSchema, () => ({
		tools: TOOLS.map((tool) => ({
			name: tool.name,
			description: OCCASIONS[tool.name],
			inputSchema: inputSchemaOf(tool.schema),
		})),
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

export async function serveStdio(store: Store): Promise<void> {
	await mementoServer(store).connect(new StdioServerTransport());
}
