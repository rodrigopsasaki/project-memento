# 0007. Presentation and enforcement are independent

**Status:** Decided by Rodrigo, 11 Dec 2026

_Earlier status: Proposed by Claude after the second review. Awaiting Rodrigo's word. Rodrigo confirmed it in the project thread on 11 Dec 2026 at 18:42 UTC._

## Context

A claim can be well grounded and already known to whoever is asking. An applicable constraint must not depend on whether an agent found it interesting.

## Decision

What is shown depends on the asker and on what they already know. What is enforced does not. The gate evaluates every applicable declaration with authority before a matching action.

## Consequences

The outcome value already knew changes presentation only.

## Retire when

Never. This is an invariant.
