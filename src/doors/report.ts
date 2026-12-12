// The trial: what Memento offered, what the owner said, and what the owner marked by hand as a decision it
// should have offered. Bars are the owner's, recorded in intake when set; until then the defaults below hold.
import { z } from "zod";
import type { IntakeLine } from "../core/intake.js";
import { DeclareArgs } from "../core/journal.js";

export const DEFAULT_BARS = { offeredShare: 2 / 3, maxDeclineShare: 1 / 2 } as const;

export const Bars = z.strictObject({
	offeredShare: z.number().min(0).max(1),
	maxDeclineShare: z.number().min(0).max(1),
});
export type Bars = z.infer<typeof Bars>;

export const HandMark = z.strictObject({ text: z.string().min(1), offered: z.boolean() });

export const HAND_MARK = "hand-mark";
export const TRIAL_BARS = "trial-bars";

function json(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

export interface Trial {
	readonly sessions: number;
	readonly debriefs: number;
	readonly offers: number;
	readonly yes: number;
	readonly edit: number;
	readonly no: number;
	readonly unanswered: number;
	readonly marks: number;
	readonly marksOffered: number;
	readonly bars: Bars;
	readonly barsSetByOwner: boolean;
}

export function trialOf(lines: readonly IntakeLine[]): Trial {
	let sessions = 0;
	let debriefs = 0;
	let offers = 0;
	const answers = { yes: 0, edit: 0, no: 0 };
	let unanswered = 0;
	let marks = 0;
	let marksOffered = 0;
	let bars: Bars = { ...DEFAULT_BARS };
	let barsSetByOwner = false;
	for (const line of lines) {
		if (!("body" in line)) continue;
		const body = line.body;
		if (body.kind === "hook" && body.hook === "session-start") sessions++;
		if (body.kind === "output" && body.to === "hook:debrief") {
			debriefs++;
			const parsed = z.strictObject({ keys: z.array(z.string()) }).safeParse(json(body.body));
			if (parsed.success) offers += parsed.data.keys.length;
		}
		if (body.kind === "output" && body.to === "hook:marker" && body.body.startsWith("offered, no answer: ")) {
			unanswered += body.body.slice("offered, no answer: ".length).split("; ").length;
		}
		if (body.kind === "tool-call" && body.tool === "declare") {
			const args = DeclareArgs.safeParse(json(body.args));
			if (args.success && args.data.offer !== undefined) answers[args.data.offer.answer]++;
		}
		if (body.kind === "owner-answer" && body.offer === HAND_MARK) {
			const mark = HandMark.safeParse(json(body.answer));
			if (mark.success) {
				marks++;
				if (mark.data.offered) marksOffered++;
			}
		}
		if (body.kind === "owner-answer" && body.offer === TRIAL_BARS) {
			const set = Bars.safeParse(json(body.answer));
			if (set.success) {
				bars = set.data;
				barsSetByOwner = true;
			}
		}
	}
	return { sessions, debriefs, offers, ...answers, unanswered, marks, marksOffered, bars, barsSetByOwner };
}

const percent = (n: number) => `${Math.round(n * 100)}%`;

export function describeTrial(t: Trial): string {
	const answered = t.yes + t.edit + t.no;
	const offeredShare = t.marks === 0 ? undefined : t.marksOffered / t.marks;
	const declineShare = answered === 0 ? undefined : t.no / answered;
	const lines = [
		`Sessions: ${t.sessions}. Debriefs: ${t.debriefs}. Offers: ${t.offers}.`,
		`Answers: ${t.yes} yes, ${t.edit} edited, ${t.no} no, ${t.unanswered} with no answer.`,
		`Decisions you marked by hand: ${t.marks}, of which Memento had offered ${t.marksOffered}.`,
		`Bars (${t.barsSetByOwner ? "yours" : "defaults until you set them"}): at least ${percent(t.bars.offeredShare)} of your marked decisions offered; at most ${percent(t.bars.maxDeclineShare)} of answered offers declined.`,
		offeredShare === undefined
			? "Offered share: nothing marked yet."
			: `Offered share: ${percent(offeredShare)}, ${offeredShare >= t.bars.offeredShare ? "meets the bar" : "below the bar"}.`,
		declineShare === undefined
			? "Decline share: nothing answered yet."
			: `Decline share: ${percent(declineShare)}, ${declineShare <= t.bars.maxDeclineShare ? "within the bar" : "over the bar"}.`,
	];
	return lines.join("\n");
}
