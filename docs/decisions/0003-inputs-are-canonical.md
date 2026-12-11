# 0003. Inputs are canonical: the intake log and replay

**Status:** Decided by Rodrigo, 11 Dec 2026

## Context

Real usage takes time to accumulate and must not be lost. Evolved versions have to be able to replay exactly what earlier versions received.

## Decision

Every input is written verbatim to an append-only intake log before anything interprets it. That covers hook payloads, tool calls and their arguments, the owner's answers, the clock, random seeds, Enola's output, the contents of any file read as a door, and later every model prompt and raw response. Each record carries the Memento version, the configuration, the repository commit, the host and the agent's model. Outputs are logged as well. One command rebuilds all state from intake.

## Consequences

The journal becomes derived. The core never reads the world directly. Replay shows exactly what a new version would have recorded and said. It cannot show how a person would have reacted to a different answer. The log holds everything typed and every tool result, so it stays out of git, and a copy of it has to live somewhere other than one laptop.

## Retire when

Never. This is an invariant.
