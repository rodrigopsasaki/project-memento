// The gate (decision 0007, invariant 6): before a matching action it evaluates every applicable declaration that
// has authority. It reads held state only. What was shown, walked or marked as already known is not an input.
import { type Held, type HeldItem, stands } from "./held.js";
import type { Scope } from "./records.js";

export interface Action {
	readonly paths: readonly string[];
	readonly stamps: readonly string[];
}

function applies(scope: Scope, action: Action): boolean {
	switch (scope.kind) {
		case "everywhere":
			return true;
		case "kind":
			// A structural query is not evaluated until the skeleton exists, so it applies: enforcement errs
			// towards evaluating a rule, never towards skipping one.
			return true;
		case "node": {
			const anchor = scope.anchor;
			if (anchor.kind === "stamp") return action.stamps.includes(anchor.id);
			const prefix = anchor.path.endsWith("/") ? anchor.path : `${anchor.path}/`;
			return action.paths.some((path) => path === anchor.path || path.startsWith(prefix));
		}
	}
}

export function gate(held: Held, action: Action): readonly HeldItem[] {
	return held.items.filter(
		(item) => item.declaration.binding && stands(item) && applies(item.declaration.scope, action),
	);
}
