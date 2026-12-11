# 0005. Justifications are alternative sets of legs

**Status:** Decided by Rodrigo, 11 Dec 2026

_Earlier status: Proposed by Claude after the second review. Awaiting Rodrigo's word. Rodrigo confirmed it in the project thread on 11 Dec 2026 at 18:42 UTC._

## Context

Some claims need all their premises. Others have several independent supports, any one of which is enough. Losing a leg means different things in each case.

## Decision

A record has one or more justifications. Each is a set of legs that must all hold. The record stands while at least one justification is whole.

## Consequences

This is schema and is hard to change later, so it is fixed before the first loop.

## Retire when

A case appears that this shape cannot express.
