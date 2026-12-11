// The one way in: write the input to intake, then hand the written record to whatever interprets it. If the
// interpretation fails, the input is already kept.
import type { Envelope, IntakeBody, IntakeRecord } from "../core/intake.js";
import { append } from "./log.js";

export function receive<T>(
	logPath: string,
	envelope: Envelope,
	body: IntakeBody,
	interpret: (record: IntakeRecord) => T,
): T {
	const record = append(logPath, envelope, body);
	return interpret(record);
}
