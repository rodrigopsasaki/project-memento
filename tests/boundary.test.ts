import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly, importSpecifiers, readSource, tsFilesUnder } from "./support/source.js";

describe("boundary", () => {
	it("src/core imports nothing outside itself and zod", () => {
		const offenders: string[] = [];
		for (const file of tsFilesUnder("src/core")) {
			for (const specifier of importSpecifiers(readSource(file))) {
				if (specifier === "zod") continue;
				if (specifier.startsWith(".")) {
					const target = posix.normalize(posix.join(posix.dirname(file), specifier));
					if (target.startsWith("src/core/")) continue;
				}
				offenders.push(`${file} imports ${specifier}`);
			}
		}
		expect(offenders).toEqual([]);
	});

	it("no as cast in src", () => {
		const offenders: string[] = [];
		for (const file of tsFilesUnder("src")) {
			const lines = codeOnly(readSource(file)).split("\n");
			lines.forEach((line, index) => {
				if (/^\s*import\b/.test(line) || /^\s*export\s*(\*|\{)/.test(line)) return;
				if (/\bas\s+(?!const\b)[A-Za-z_{[(]/.test(line)) offenders.push(`${file}:${index + 1}`);
			});
		}
		expect(offenders).toEqual([]);
	});
});
