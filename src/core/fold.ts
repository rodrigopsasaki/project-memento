// The fold from intake to state. Filled in by the fold node; for now it counts what it was given.
import type { Json } from "./canonical.js";
import { type IntakeLine, isRemoved } from "./intake.js";

export function fold(lines: readonly IntakeLine[]): Json {
	return { intake: { records: lines.length, removed: lines.filter(isRemoved).length } };
}
