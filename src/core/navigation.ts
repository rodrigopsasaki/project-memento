// Navigation: where walks went. A separate value the held fold never reads (decision 0006). It points and never
// asserts, and takes no part in the gate.

import type { ModelInput, NavigationInput } from "./journal.js";
import { type Trails, trailsOf } from "./walks.js";

export interface Navigation {
	readonly walks: number;
	readonly trails: Trails;
	readonly byTool: Readonly<Record<string, number>>;
}

export function foldNavigation(
	inputs: readonly NavigationInput[],
	models: readonly ModelInput[] = [],
): Navigation {
	const byTool: Record<string, number> = {};
	for (const input of inputs) {
		if (input.tool === "climb-result") continue;
		byTool[input.tool] = (byTool[input.tool] ?? 0) + 1;
	}
	return {
		walks: Object.values(byTool).reduce((total, count) => total + count, 0),
		byTool,
		trails: trailsOf(inputs, models),
	};
}
