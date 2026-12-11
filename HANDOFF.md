# Handoff: start the Memento build

Written on 11 December 2026 at the end of a long design conversation between Rodrigo and Claude.
You are a fresh session. Nothing is built yet. This file tells you what exists, what is decided,
and what to do first.

## Read these, in this order

1. `AGENTS.md`: what Memento is, its invariants, its vocabulary and the code rules.
2. `docs/decisions/`: one record per decision. Each says whether Rodrigo decided it or whether
   it is a proposal still waiting for his word. Where a record and the plan disagree, the record wins.
3. `docs/plan/Memento build plan v0.3.pdf`: the design in full, 24 pages. It predates the name
   Memento and four later decisions (0003, 0005, 0006, 0007). Read sections 4 to 9 closely.
4. `docs/spikes/2026-12-11-enola-and-graphify-on-phyxius.md`: what was run and what it showed.

## What Memento is, in four sentences

A store an agent keeps with a person. Every session is recorded as it happens. What the person
can say is declared at the moment through a door, what no single session could show is digested
offline, and what it all means is worked out afresh for each decision as a portrait. It is meant
to evolve with its owner and make what they already know more useful to them.

## State

- No code. No repository history. The name is a working title.
- Two tools were tried on phyxius: Enola (chosen as the structural skeleton) and Graphify
  (optional). See the spike notes.
- The stack is decided (decision 0009).

## Your first job

Rodrigo approves every interlock graph himself, and he wants a short summary before the graph.
Draft two graphs in the interlock format he uses in his other repositories, then stop for approval.
Do not start building before he approves.

### Graph A: founding and core

1. **Scaffold** the repository on the stack in decision 0009. The gate is lint, typecheck,
   build and test, all green before every commit.
2. **Intake log and replay, first.** Every input is written verbatim to an append-only log before
   anything interprets it. One command rebuilds all state from intake. A test requires the rebuild
   to be identical on every run. Build this before any tool, because anything used before the log
   exists is lost. Decision 0003 has the requirements.
3. **Record schema as a pure core.** Events, episodes, anchors, declarations with their envelope,
   justifications, edges and the relation registry, outcomes, standing. Then the fold from intake
   to journal to held state. No disk, clock, process or network inside the core.
4. **Invariant tests.** Each invariant in `AGENTS.md` gets a named test. Write them on invented
   owners and invented facts.
5. **Bring the decision records in as the first declarations**, so Memento is used on itself
   from the first day.

### Graph B: the first loop

1. **Enola adapter:** stamps and their status through `enola locate`, the change check through
   `enola check`. Record every Enola output as intake.
2. **Four tools** on a stdio MCP server: `where`, `declare` (decision form only), `follow`
   (typed relations and standing beside each item) and `outcome` (held, failed, deviated,
   already knew, and which items the decision stood on).
3. **Two hooks for Claude Code:** a brief at session start, a debrief at session end that offers
   at most three declarations. Apply the suggestion rule from plan section 6.2.
4. **Install into Claude Code** and use it on this repository and on phyxius.
5. **No sleep stage.** A week of use shows how much gets declared and what is left for the night.

## Open decisions, all Rodrigo's

- The bars for the first loop: what share of his hand-marked decisions must have been offered,
  and how many declines are too many. Ask him before the run, not after.
- Where sealed copies of the intake log go: a private remote, an encrypted bucket, or elsewhere.
- Whether the derived state stays a file or moves to SQLite. Start with a file.
- Decisions 0005 to 0008 are proposals he has not yet confirmed in so many words.
- Later: which grain of the portrait to build first, whether Graphify runs beside Enola,
  one owner or a team.

## Verify, do not trust

- Enola's commands and flags. Run `enola --help`. The notes used version 0.5.7.
- The exact fields Claude Code passes to hooks, and how it locates the session transcript.
- Package names before publishing anything.
- Anything in the plan stated as measured: appendix A gives each source and its limit.

## How Rodrigo works

- Short summaries first. Plain language. Say what you verified and what you did not.
- A direction is not on trial. Experiments choose between mechanisms for a direction.
  Do not answer a statement of intent with a demand for proof.
- He would rather declare than have things inferred. Ask at the moment the answer is free.
- Never push, publish or change visibility without his word in that session.

## A prompt to start with

> Read HANDOFF.md, then AGENTS.md and everything in docs/decisions. Summarise in ten lines what
> Memento is and what is decided. Then draft Graph A as an interlock graph and stop for my approval.
