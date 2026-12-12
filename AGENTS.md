# AGENTS.md

Source of truth for any agent working in this repository. If it disagrees with the code,
the code wins and this file needs updating.

## What Memento is

Memento (working name) is a store an agent keeps with a person. It records every session as it
happens, lets the person declare what they know at the moment they know it, digests offline what
no single session could show, and helps an agent work out what all of it means for the decision
in front of it.

It is meant to evolve with its owner. It learns two different things and keeps them apart:
what is established, and how to find one's way through what is established.

## Three principles

1. **Declare by day.** What a person knows whole at one moment goes through a door then.
2. **Digest by night.** Recurrence, contrast, drift and missed moments need more than one
   session. Only those are inferred, offline.
3. **Rearticulate in the moment.** What the held knowledge means is built for the decision at
   hand, by the agent, as a portrait. This is the part the world does not have yet, and it is
   the direction of the build.

Knowledge is local when it is made. Sleep can connect it to other regions. Relevance is settled
only when someone asks, and by who is asking.

## Vocabulary

- **Intake:** every input, verbatim, in an append-only log. The only primary store.
- **Journal:** episodes and events, derived from intake.
- **Held:** declarations and typed edges with standing, derived from the journal.
- **Navigation:** hints, priming, regions and bridges. Derived from walk traces. A separate store.
- **Portrait:** the working state an agent builds for one decision. Journaled, never held.
- **Door:** a typed declaration with a shared envelope. Forms: decision first, runbook next.
- **Hook:** a mechanical tripwire at a session, turn or file event.
- **Sleep:** the offline job. The only place the system calls a model.
- **Stamp:** Enola's anchor for a symbol. Its status is current, rewritten, moved or gone.
- **Justification:** a set of legs that must all hold. A record may have several.
- **Standing:** authority, evidence, applicability, effectiveness. Four things, read separately.

## Invariants

If a change would break one of these, stop and say so.

1. **Inputs are canonical. Everything derived is disposable.** Nothing enters except through
   intake. Rebuilding from intake gives identical state on every run.
2. **The core is pure.** No disk, clock, process or network. Time, randomness and every outside
   result arrive as intake records.
3. **The store calls no model during a session.** Sleep is the only place the system calls one,
   and its prompts and raw responses are intake.
4. **Whose words are whose is a type.** The owner's word is kept verbatim. A file carries its
   author. An agent's reading is marked as one. A night proposal is only a proposal.
5. **Nothing inferred binds without the owner's word.** Surviving a re-test earns a question.
6. **Presentation and enforcement are independent.** Before a matching action the gate evaluates
   every applicable declaration that has authority, whatever the walk visited and whatever is
   marked as already known.
7. **Navigation never alters what is held.** It is grounded by use, it points and never asserts,
   and it takes no part in the gate.
8. **A record stands while one of its justifications has all its legs.**
9. **Standing has no combined score.**
10. **Structure is given, never learned.** Enola supplies it. Anchors are Enola's stamps.
11. **Use it on itself.** Decisions about Memento are declarations in Memento.

## Two kinds of statement

A direction says where the system is going and is not on trial. A measurement says what happened
when something was tried. Experiments here choose between mechanisms for a direction.

## Layout

One package.

- `src/core/`: records, the registry, the folds, the gate. Pure. Imports only zod and itself.
- `src/intake/`: the log, its envelope, sealing and replay.
- `src/folder/`: files on disk, configuration, the derived state.
- `src/skeleton/`: the Enola adapter.
- `src/doors/`: the Claude Code hooks, the MCP server, the command line.
- `src/night/`: the night's driver, the history door, and the one place a model is called.
- `tests/`: properties of the structure, on invented owners.

A test enforces that `src/core` imports nothing outside itself and zod.

## Code rules

- Strict TypeScript, ESM, Node 22 or later, pnpm, tsup, Vitest, Biome.
- No `as`, no `!`, no `any`. Narrow with a guard.
- Discriminated unions, so illegal states cannot be represented.
- Every row read from disk goes through a type guard.
- Dependencies: zod and the MCP SDK. Phyxius where it is exactly what a part needs.
- Tests and examples use invented names and facts. No real person's words are ever committed.
- The intake log is never committed and never rewritten. Removing something from it is a
  deliberate act by hand that leaves a marker.

## Gate

All four green before every commit: lint, typecheck, build, test.

## Commits

Conventional Commits. The subject states the why. The body justifies the choice and names the
tradeoff. Never push, publish or change visibility without the owner's word in that session.

## Not in scope yet

The night's check-and-fold and reconcile stages. Night material other than commit history and
recorded walks. Declaration forms other than decision. More than one owner.

Agents may start and branch walks across local Git checkouts. Walk steps, notes, connections and
offline hints remain navigation. A working-tree symbol carries an Enola stamp. A Git path visit
carries its checkout and revision. A shared walk directory has no authority over a peer project's decisions.
