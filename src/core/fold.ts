// The whole fold: intake to journal to held, with navigation kept beside it. Pure: the same intake always gives
// the same state.
import { readDecisionRecords } from "./decision-record.js";
import { foldHeld, type Held } from "./held.js";
import type { IntakeLine } from "./intake.js";
import { type FileReader, foldJournal, type Journal } from "./journal.js";
import { foldNavigation, type Navigation } from "./navigation.js";

export interface State {
	readonly journal: Pick<Journal, "episodes" | "events">;
	readonly held: Held;
	readonly navigation: Navigation;
	readonly declines: Journal["declines"];
	readonly rejected: Journal["rejected"];
	readonly intake: { readonly records: number; readonly removed: number };
}

export function fold(lines: readonly IntakeLine[], readFile: FileReader = readDecisionRecords): State {
	const journal = foldJournal(lines, readFile);
	const held = foldHeld({
		events: journal.events,
		declarations: journal.declarations,
		outcomes: journal.outcomes,
	});
	return {
		journal: { episodes: journal.episodes, events: journal.events },
		held,
		navigation: foldNavigation(journal.navigation),
		declines: journal.declines,
		rejected: journal.rejected,
		intake: { records: lines.length, removed: journal.removed },
	};
}
