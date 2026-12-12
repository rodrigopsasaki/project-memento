// The whole fold: intake to journal to held, with navigation kept beside it. Pure: the same intake always gives
// the same state.
import { readDecisionRecords } from "./decision-record.js";
import { foldHeld, type Held } from "./held.js";
import type { IntakeLine } from "./intake.js";
import { type FileReader, foldJournal, type Journal } from "./journal.js";
import { foldNavigation, type Navigation } from "./navigation.js";
import { foldNight, heldFromNight, type NightState } from "./night.js";

export interface State {
	readonly journal: Pick<Journal, "episodes" | "events">;
	readonly held: Held;
	readonly navigation: Navigation;
	readonly night: NightState;
	readonly declines: Journal["declines"];
	readonly rejected: Journal["rejected"];
	readonly intake: { readonly records: number; readonly removed: number };
}

export function fold(lines: readonly IntakeLine[], readFile: FileReader = readDecisionRecords): State {
	const journal = foldJournal(lines, readFile);
	const night = foldNight({
		commits: journal.commits,
		models: journal.models,
		nights: journal.nights,
		answers: journal.nightAnswers,
	});
	const fromNight = heldFromNight(night, journal.commits, journal.nightAnswers, "owner");
	const held = foldHeld({
		events: journal.events,
		declarations: [...journal.declarations, ...fromNight.declarations].sort((a, b) => a.intake - b.intake),
		outcomes: journal.outcomes,
		takenOut: fromNight.takenOut,
	});
	return {
		journal: { episodes: journal.episodes, events: journal.events },
		held,
		navigation: foldNavigation(journal.navigation, journal.models),
		night,
		declines: journal.declines,
		rejected: journal.rejected,
		intake: { records: lines.length, removed: journal.removed },
	};
}
