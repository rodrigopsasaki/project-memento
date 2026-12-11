// Canonical JSON: object keys sorted at every depth, no whitespace. The same value always gives the same text,
// which is what makes a rebuild comparable byte for byte and a hash meaningful.

export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

export function canonicalJson(value: Json): string {
	if (value === null || typeof value !== "object") return JSON.stringify(value);
	if (isJsonArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	const keys = Object.keys(value).sort();
	const parts: string[] = [];
	for (const key of keys) {
		const child = value[key];
		if (child === undefined) continue;
		parts.push(`${JSON.stringify(key)}:${canonicalJson(child)}`);
	}
	return `{${parts.join(",")}}`;
}

function isJsonArray(value: Json): value is readonly Json[] {
	return Array.isArray(value);
}
