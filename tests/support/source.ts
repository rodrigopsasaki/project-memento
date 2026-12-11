import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const repoRoot = new URL("../..", import.meta.url).pathname;

/** Every .ts file under a directory, relative to the repository root. */
export function tsFilesUnder(dir: string): string[] {
	const out: string[] = [];
	const walk = (rel: string): void => {
		for (const name of readdirSync(join(repoRoot, rel))) {
			const child = join(rel, name);
			if (statSync(join(repoRoot, child)).isDirectory()) walk(child);
			else if (name.endsWith(".ts")) out.push(child);
		}
	};
	walk(dir);
	return out.sort();
}

export function readSource(rel: string): string {
	return readFileSync(join(repoRoot, rel), "utf8");
}

/** Source with comments and string contents blanked, so a search sees only code. */
export function codeOnly(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/\/\/[^\n]*/g, " ")
		.replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
		.replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
		.replace(/`(?:[^`\\]|\\.)*`/g, "``");
}

/** The module specifiers a file imports, statically or dynamically. */
export function importSpecifiers(source: string): string[] {
	const found: string[] = [];
	const patterns = [
		/\bfrom\s+["']([^"']+)["']/g,
		/\bimport\s+["']([^"']+)["']/g,
		/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
		/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
	];
	for (const pattern of patterns) {
		for (const match of source.matchAll(pattern)) {
			const specifier = match[1];
			if (specifier !== undefined) found.push(specifier);
		}
	}
	return found;
}
