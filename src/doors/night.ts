// How the night is shown: the morning's questions, and a full account of one night for the trial.
import type { State } from "../core/fold.js";
import type { CheckResult, Night, Proposal } from "../core/night.js";

function short(sha: string): string {
	return sha.slice(0, 10);
}

export function lastNight(state: State): Night | undefined {
	return [...state.night.nights].reverse().find((n) => n.commits.length > 0);
}

export function describeMorning(state: State): string {
	const night = lastNight(state);
	if (night === undefined)
		return "No night has run yet. Import some history or work a few sessions, then run: memento sleep";
	const questions = state.night.questions.filter((q) => q.night === night.id);
	const own = state.night.proposals.filter((p) => p.night === night.id);
	const survived = own.filter((p) => p.status !== "open" && p.status !== "expired").length;
	const lines = [
		`Morning after ${night.id}: read ${night.commits.length} commits of ${night.repository}, drew ${own.length} proposals, ${survived} survived being asked again in other words.`,
	];
	if (!night.ended) lines.push("This night has not finished. Run memento sleep again to go on.");
	if (questions.length === 0) lines.push("No questions this morning.");
	for (const q of questions) {
		const p = own.find((candidate) => candidate.id === q.proposal);
		const status = p?.answer ? ` [answered ${p.answer.answer}]` : "";
		lines.push(`\n${q.proposal}${status}\n  ${q.text}`);
	}
	if (questions.some((q) => own.find((p) => p.id === q.proposal)?.answer === null)) {
		lines.push(
			'\nTo answer: memento morning answer <id> yes | no | edit "your own words". Nothing binds until you answer yes or in your own words.',
		);
	}
	return lines.join("\n");
}

function drawText(p: Proposal): string {
	if (p.draws.length === 0) return "not re-tested yet";
	return p.draws.map((d) => `${d.stage.replace("retest-", "wording ")}: ${d.verdict}`).join(", ");
}

function checkText(c: CheckResult | undefined): string {
	if (c === undefined) return "not checked";
	if (c.later === 0) return "silent (no later commit touched its files)";
	const quoted = c.quote ? ` — ${short(c.quote.sha)} "${c.quote.text.slice(0, 120)}"` : "";
	return `${c.verdict}${c.unquoted ? " (the model's verdict had no quote that checks out)" : ""} against ${c.later} later commits${quoted}`;
}

export function describeNight(state: State, nightId?: string): string {
	const night =
		nightId === undefined
			? lastNight(state)
			: state.night.nights.find((candidate) => candidate.id === nightId);
	if (night === undefined) return "No such night.";
	const own = state.night.proposals.filter((p) => p.night === night.id);
	const rejected = state.night.rejected;
	const lines = [
		`${night.id}: ${night.commits.length} commits of ${night.repository} in ${night.windows.length} windows, up to ${night.spanEnd ?? "now"}${night.ended ? "" : " (not finished)"}.`,
		`Proposals: ${own.length} (${own.filter((p) => p.origin === "moments").length} from single windows, ${own.filter((p) => p.origin === "across").length} across windows). Refused by the checks: ${rejected.length}.`,
		"",
	];
	for (const p of own) {
		const c = state.night.checks.find((candidate) => candidate.proposal === p.id);
		lines.push(
			`${p.id} [${p.status}] ${p.origin}, ${p.kind}, ${p.legs.length} commits in ${p.windows.length} window(s)`,
			`  ${p.statement}`,
			`  rests on: ${p.legs.map(short).join(", ")}`,
			`  re-test: ${drawText(p)}`,
			`  later history: ${checkText(c)}`,
			"",
		);
	}
	const checked = own.filter((p) => state.night.checks.some((c) => c.proposal === p.id));
	if (checked.length > 0) lines.push(checkTable(own, state.night.checks));
	return lines.join("\n");
}

/** The experiment's table: what later history did with each group of proposals. */
export function checkTable(own: readonly Proposal[], checks: readonly CheckResult[]): string {
	const groups: [string, (p: Proposal) => boolean][] = [
		["survived re-test", (p) => p.status !== "open" && p.status !== "expired"],
		["expired at re-test", (p) => p.status === "expired"],
		["from a single window", (p) => p.origin === "moments"],
		["across windows", (p) => p.origin === "across"],
		["all", () => true],
	];
	const rows = ["group | proposals | borne out | contradicted | silent | no later commit"];
	for (const [name, test] of groups) {
		const members = own.filter(test);
		const of = (verdict: string, none: boolean) =>
			members.filter((p) => {
				const c = checks.find((candidate) => candidate.proposal === p.id);
				if (c === undefined) return verdict === "silent" && none;
				return none ? c.later === 0 : c.later > 0 && c.verdict === verdict;
			}).length;
		rows.push(
			`${name} | ${members.length} | ${of("borne-out", false)} | ${of("contradicted", false)} | ${of("silent", false)} | ${of("silent", true)}`,
		);
	}
	return rows.join("\n");
}
