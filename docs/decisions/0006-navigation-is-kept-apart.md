# 0006. Navigation is kept apart from what is held

**Status:** Decided by Rodrigo, 11 Dec 2026

_Earlier status: Proposed by Claude after the second review. Awaiting Rodrigo's word. Rodrigo confirmed it in the project thread on 11 Dec 2026 at 18:42 UTC._

## Context

The system learns two things: what is established, and how to find one's way through it. The second is grounded by use, not by evidence.

## Decision

Hints, priming, regions and bridges live in their own derived store. They point and never assert. They take no part in reasoning or in the gate. Credit goes only to items an outcome names as what the decision stood on. A share of walks runs with navigation off.

## Consequences

Learning to navigate can never change what is true. The same switch gives the long-run comparison of a store that learns from walks against one that does not.

## Retire when

Never, as a separation.
