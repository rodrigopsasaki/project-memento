// Navigation: where walks went. A separate value the held fold never reads (decision 0006). It points and never
// asserts, and takes no part in the gate. Graph 0001 only makes the separation; the content comes later.
import type { NavigationInput } from "./journal.js";

export interface Navigation {
	readonly walks: number;
	readonly byTool: Readonly<Record<string, number>>;
}

export function foldNavigation(inputs: readonly NavigationInput[]): Navigation {
	const byTool: Record<string, number> = {};
	for (const input of inputs) byTool[input.tool] = (byTool[input.tool] ?? 0) + 1;
	return { walks: inputs.length, byTool };
}
