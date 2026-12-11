import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stateOf } from "../src/folder/state.js";
import { append, IntakeRefusal, parseLog, readLog, removeByHand, verifyChain } from "../src/intake/log.js";
import { receive } from "../src/intake/receive.js";
import { exportTo } from "../src/intake/seal.js";
import { inventedEnvelope, scratchFolder } from "./support/invented.js";

describe("intake", () => {
	it("a record is appended before it is interpreted", () => {
		const f = scratchFolder();
		const body = { kind: "hook", hook: "session-start", payload: '{"owner":"Ada Quill"}' } as const;
		let seenOnDisk = 0;
		expect(() =>
			receive(f.log, inventedEnvelope, body, () => {
				seenOnDisk = readLog(f.log).lines.length;
				throw new Error("the interpreter failed");
			}),
		).toThrow("the interpreter failed");
		expect(seenOnDisk).toBe(1);
		expect(readLog(f.log).lines).toHaveLength(1);
	});

	it("the body is kept byte for byte", () => {
		const f = scratchFolder();
		const payload = '{ "said" : "Ünïcode, tabs\t, CRLF\r\n and  two spaces " }  \n';
		append(f.log, inventedEnvelope, { kind: "tool-call", tool: "declare", args: payload });
		const [line] = readLog(f.log).lines;
		expect(line && "body" in line && line.body.kind === "tool-call" ? line.body.args : undefined).toBe(
			payload,
		);
	});

	it("the hash chain detects an edited record", () => {
		const f = scratchFolder();
		append(f.log, inventedEnvelope, { kind: "seed", seed: "first" });
		append(f.log, inventedEnvelope, { kind: "seed", seed: "second" });
		expect(verifyChain(readLog(f.log).lines)).toEqual([]);
		writeFileSync(f.log, readFileSync(f.log, "utf8").replace('"second"', '"altered"'));
		expect(verifyChain(readLog(f.log).lines)).toEqual([
			{ seq: 1, because: "its content does not match its hash" },
		]);
	});

	it("a torn last line is reported, not dropped", () => {
		const f = scratchFolder();
		append(f.log, inventedEnvelope, { kind: "seed", seed: "kept" });
		appendFileSync(f.log, '{"seq":1,"prev":"half a wri');
		const read = readLog(f.log);
		expect(read.lines).toHaveLength(1);
		expect(read.torn).toEqual({ lineNumber: 2, text: '{"seq":1,"prev":"half a wri' });
		expect(() => append(f.log, inventedEnvelope, { kind: "seed", seed: "more" })).toThrow(IntakeRefusal);
		expect(readFileSync(f.log, "utf8").endsWith("half a wri")).toBe(true);
	});

	it("a removal by hand leaves a marker the chain accepts", () => {
		const f = scratchFolder();
		append(f.log, inventedEnvelope, { kind: "owner-answer", offer: "o-1", answer: "an invented secret" });
		append(f.log, inventedEnvelope, { kind: "seed", seed: "after" });
		removeByHand(f.log, 0, "Ada Quill", "typed a password by mistake");
		const text = readFileSync(f.log, "utf8");
		expect(text).not.toContain("an invented secret");
		const lines = readLog(f.log).lines;
		expect(lines[0]).toMatchObject({
			seq: 0,
			removed: { by: "Ada Quill", because: "typed a password by mistake" },
		});
		expect(verifyChain(lines)).toEqual([]);
	});

	it("rebuild from intake is identical on every run", () => {
		const f = scratchFolder();
		for (let i = 0; i < 25; i++) append(f.log, inventedEnvelope, { kind: "seed", seed: `s-${i}` });
		const text = readFileSync(f.log, "utf8");
		const first = stateOf(parseLog(text).lines);
		for (let run = 0; run < 20; run++) {
			const again = stateOf(parseLog(text).lines);
			expect(again.text).toBe(first.text);
			expect(again.hash).toBe(first.hash);
		}
	});

	it("export copies the log and its seal and never overwrites", () => {
		const f = scratchFolder();
		append(f.log, inventedEnvelope, { kind: "seed", seed: "x" });
		const destination = `${f.root}/sealed-copy`;
		const sealed = exportTo(f.log, f.seal, destination);
		expect(readFileSync(`${destination}/log.jsonl`, "utf8")).toBe(readFileSync(f.log, "utf8"));
		expect(sealed.records).toBe(1);
		expect(() => exportTo(f.log, f.seal, destination)).toThrow(IntakeRefusal);
	});
});
