// Canonical JSON: object keys sorted at every depth, no whitespace, undefined fields left out. The same value
// always gives the same text, which is what makes a rebuild comparable byte for byte and a hash meaningful.

export function canonicalJson(value: unknown): string {
	if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
	if (typeof value === "number") {
		if (!Number.isFinite(value)) throw new Error("Canonical JSON has no form for a non-finite number.");
		return JSON.stringify(value);
	}
	if (Array.isArray(value))
		return `[${value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",")}]`;
	if (isRecord(value)) {
		const parts: string[] = [];
		for (const key of Object.keys(value).sort()) {
			const child = value[key];
			if (child === undefined) continue;
			parts.push(`${JSON.stringify(key)}:${canonicalJson(child)}`);
		}
		return `{${parts.join(",")}}`;
	}
	throw new Error(`Canonical JSON has no form for a ${typeof value}.`);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}
