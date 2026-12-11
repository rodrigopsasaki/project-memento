# 0004. Enola is the skeleton, and anchors are its stamps

**Status:** Decided by Rodrigo to start with Enola; the stamp design is Claude's proposal from the spike

## Context

Structure is coarse and quick to traverse, and other kinds of knowledge refine it. Enola was run on phyxius.

## Decision

Enola supplies entities, relations, the change check and the stamp for a symbol. A record about code keeps its stamp and is checked for status before use. A stamp that comes back gone is tried against the inner hash before anyone is asked.

## Consequences

No anchor ledger of our own. Enola is pinned by version behind one adapter. Subjects outside code need another source later.

## Retire when

Enola's format changes in a way the adapter cannot absorb.
