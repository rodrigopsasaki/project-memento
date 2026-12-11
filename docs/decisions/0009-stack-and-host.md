# 0009. Stack and first host

**Status:** Stack accepted by Rodrigo, 11 Dec 2026. Host is Claude's proposal

## Context

The stack follows dialeto's primitives branch.

## Decision

Strict TypeScript, ESM, Node 22 or later, pnpm, tsup, Vitest, Biome. Runtime dependencies are zod and the MCP SDK, with phyxius where it fits exactly. Append-only files for intake and a derived state file. Claude Code is the first host, through hooks and a stdio MCP server. Enola is an external binary called through its command line. No model in the first loop.

## Consequences

The derived state may move to SQLite when walks need indexes.

## Retire when

A second host is added, or the derived state outgrows a file.
