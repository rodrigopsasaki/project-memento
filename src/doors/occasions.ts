// When an agent should call each tool. An agent decides from the description, so the occasion is the
// specification. First drafts from plan 5.5, kept as data so they can change without touching code.

export const OCCASIONS: Readonly<Record<string, string>> = {
	start_walk:
		"Start an investigation with the question you want to answer. Keep the returned walk ID for climbs and notes.",
	climb:
		"Inspect source, list a directory, search for a literal term (view search), inspect path history, or read the full commit message (view commit and a revision). Use view symbol with a name in term to get Enola stamps from the current working tree. Set from to any earlier step in this walk to branch. Supply a local checkout path in repository to cross repositories. Repository paths resolve from the Memento store root. Use the returned nextOffset for another page, with the same revision and path. Matching visits from other walks are shown.",
	connect_steps:
		"Leave an agent-authored navigation link between two visited steps, even in different walks or repositories. Explain what makes the crossing worth following.",
	walk_note:
		"Leave an observation, hypothesis, unresolved question, dead end or decision-specific portrait. Attach it to the relevant walk or step for later agents and sleep.",
	recall_walk:
		"List investigations, search questions, notes and locations, or resume a walk by ID. Supply a step ID to see its saved evidence. Includes explicit connections and offline hints with their supporting steps.",
	where:
		"Call when you start work in a place and before any offer. It returns what is held at this anchor and above it, what is missing, and any open question about it. Give the anchor as a repository-relative path.",
	declare:
		"Form decision. Offer this when the owner settles something that will constrain later work in this place: a choice between alternatives, a rule, a reversal of something held, or an exception to it. Call where first and name what the decision touches. Say which move you believe it is and quote the owner's words verbatim in declaredBy.verbatim; if the owner confirmed or edited your draft, the confirmed text is their words. Do not offer for a choice that only affects the task in hand, for something already held in the same words, or for anything the owner declined in this session. Offer at a pause, never mid-task. Without the owner's words, declare it as an agent-reading: it is shown and never binds.",
	follow:
		"Call on an item that where returned when you need to see what it stands on or what stands on it. It returns the item's typed relations, each with its four standing dimensions (authority, evidence, applicability, effectiveness), and how many relations of each family leave it, so you can choose which to follow next.",
	outcome:
		"Call after acting on a held decision, or after it was shown to you. Say held, failed, deviated or already-knew, and in one line what differed. Name in stoodOn the items your decision actually rested on.",
} as const;
