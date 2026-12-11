# Spike: Enola and Graphify on phyxius

Run on 11 December 2026 in a cloud workspace, on a clone of `rodrigopsasaki/phyxius` at commit
`986b5b0`. Nothing was changed in the real repository. One repository, one language, hand-made
edits: treat the numbers as a first look.

## Enola 0.5.7

Installed with `pip install enola-cli` (Apache 2.0).

| Command | Result |
|---|---|
| `enola --generate .` | 3,133 facts and 64 insights in 0.73 s |
| fact kinds | symbol 2,341, dependency 487, file_ref 155, test_ref 87, module 61, extraction 2 |
| relation kinds | calls 2,689, declares 2,339, names 461, imports 445, has_method 32, instantiates 27, implements 3 |
| `docs.jsonl` | 357 doc comments, each tied to a symbol |
| `enola constraints mine .` | 90 candidate rules. Most are property tautologies. Two are real: calls leaving components land only in core and utils (50 of 50), calls leaving utils land only in core (21 of 21) |

### Identity

Four edits in a copy: a body edit, a file renamed in place, a symbol renamed, a directory moved.

- Raw ids: the body edit kept its id. The other three changed theirs. 131 of 3,085 ids changed.
- Of 97 changed symbols, 73 re-match by hash: 72 by body hash, 1 by inner hash. The other 24
  are members with no body hash.

### Stamps

`enola locate <file>:<line> --json .` returns a stamp. `enola locate --stamps <file> --json .`
checks stamps against the current tree. Four stamps checked against the edited copy:

| Edit | Status |
|---|---|
| file renamed in place | moved |
| directory moved | moved |
| body edited | rewritten (body) |
| symbol renamed | gone, no candidates, although the inner hash was unchanged |

### Change check

After `enola baseline pin .`, one cross-package import was added. `enola check --summary .`
reported that the clock package now uses journal. `enola check --json .` lists each added edge
with source, kind and target. A rename shows as one removal and one addition.

### Also worth knowing

- `enola plan` reports which declared rules govern an intended change. A report, never a gate.
- Intent can be declared in a Markdown page's front matter under `enola_intent:`, with typed
  relations to other pages and code anchors, and is checked at every snapshot.
- `enola constraints ledger` lists every exemption with its owner and age.

## Graphify 0.9.129

Installed with `pip install graphifyy`. No model key was set, so only the deterministic pass ran.

| Command | Result |
|---|---|
| `graphify update .` | 4,111 nodes, 7,808 edges, 291 communities in 5.3 s |
| nodes by source | JSON 1,737, TypeScript 1,486, Markdown 727, YAML 139 |
| edge confidence | 7,325 extracted, 483 inferred |
| document links | 349 inferred links from 169 Markdown sections to 125 symbols. In every case the symbol's name appears in backticks in that file |
| rationale nodes | 2 |
| `graphify save-result`, `graphify reflect` | outcomes (useful, dead end, corrected) fold into a lessons file with no model call |

Limits seen: ids are built from path and name with no content hash, so a file rename changed
them with nothing to re-match by. No pin-and-check gate was found. A why question returned 529
neighbouring nodes, cut at the budget.

## Call

Enola is the skeleton, the anchor and the structural law. Graphify is optional: its document
links are the one thing Enola did not show, and its lessons digest is worth copying.
