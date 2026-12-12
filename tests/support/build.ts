// Tests that drive the real binary need it built first.
import { execFileSync } from "node:child_process";

export default function setup(): void {
	execFileSync("pnpm", ["exec", "tsup", "--silent"], { stdio: "inherit" });
}
