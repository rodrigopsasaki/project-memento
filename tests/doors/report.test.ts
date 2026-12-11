import { describe, expect, it } from "vitest";
import { DEFAULT_BARS, describeTrial, HAND_MARK, TRIAL_BARS, trialOf } from "../../src/doors/report.js";
import { InventedLog } from "../support/intake.js";

describe("trial report", () => {
	it("counts offers, answers and hand marks against the default bars", () => {
		const log = new InventedLog();
		log.add({ kind: "hook", hook: "session-start", payload: "{}" });
		log.add({ kind: "output", to: "hook:debrief", body: JSON.stringify({ keys: ["a", "b", "c"] }) });
		const answer = (key: string, value: string) =>
			log.add({
				kind: "tool-call",
				tool: "declare",
				args: JSON.stringify({
					statement: "s",
					words: "w",
					move: { move: "new" },
					declaredBy: { kind: "owner", owner: "Ada Quill", verbatim: "w" },
					offer: { key, answer: value },
				}),
			});
		answer("a", "yes");
		answer("b", "no");
		log.add({ kind: "output", to: "hook:marker", body: "offered, no answer: c" });
		log.add({
			kind: "owner-answer",
			offer: HAND_MARK,
			answer: JSON.stringify({ text: "piers open at six", offered: true }),
		});
		log.add({
			kind: "owner-answer",
			offer: HAND_MARK,
			answer: JSON.stringify({ text: "no wax lanterns", offered: false }),
		});
		const trial = trialOf(log.lines());
		expect(trial).toMatchObject({
			sessions: 1,
			debriefs: 1,
			offers: 3,
			yes: 1,
			no: 1,
			unanswered: 1,
			marks: 2,
			marksOffered: 1,
			barsSetByOwner: false,
		});
		expect(trial.bars).toEqual(DEFAULT_BARS);
		const said = describeTrial(trial);
		expect(said).toContain("Offered share: 50%, below the bar.");
		expect(said).toContain("Decline share: 50%, within the bar.");
	});

	it("the owner's bars replace the defaults", () => {
		const log = new InventedLog();
		log.add({
			kind: "owner-answer",
			offer: TRIAL_BARS,
			answer: JSON.stringify({ offeredShare: 0.5, maxDeclineShare: 0.2 }),
		});
		const trial = trialOf(log.lines());
		expect(trial.barsSetByOwner).toBe(true);
		expect(describeTrial(trial)).toContain("Bars (yours): at least 50%");
	});
});
