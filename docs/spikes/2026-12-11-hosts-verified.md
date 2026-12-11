# Spike: what Graph B builds on, checked

Run on 11 December 2026 for graph 0002, node `verify-hosts`. Enola was run on a small invented
TypeScript project, not on a real repository. Recorded outputs are in `tests/fixtures/enola/`, and
hook payloads with invented content are in `tests/fixtures/hosts/`.

## Enola 0.5.7

Installed with `pip install enola-cli` in an isolated environment. `enola --version` prints
`enola version 0.5.7`.

| Command | What it does | Verified |
|---|---|---|
| `enola locate --names a,B.c --json .` | Each name resolves to symbols with `id`, `name`, `symbol_kind`, `file`, `line`, `end_line`, `body_hash`, `inner_hash`, `cited_hash`, `cited_lines`. `match` is `one` or more | Yes |
| `enola locate --stamps <jsonl> --json .` | Takes stamps as `{id, body_hash, name}` lines. Returns `{stamps: [{stamp, status, symbol?}]}` | Yes |
| `enola baseline pin .` | Pins the current snapshot under `.enola/baseline/` | Yes |
| `enola check --json .` | Grades the change against the pin. Exits 0 clean, 1 regression, 2 error, 3 declined. Fails nothing unless `--fail-on` is given. Added and removed edges are in `diff.edges_added` and `diff.edges_removed` as `{source, kind, target, repo}` | Yes |
| `enola check --summary .` | Plain-language summary | Yes |
| `enola --generate .` | Writes the snapshot to `.enola/facts.jsonl` | Yes |

Stamp statuses, per `enola locate --help`: current, rewritten, moved, present, gone, ambiguous. The
three edits checked:

| Edit | Status |
|---|---|
| Function body changed | rewritten |
| Directory moved (`src/harbour` to `src/port`) | moved, with the new symbol |
| Method renamed (`brightness` to `glow`) | gone, no candidates |

Recovering a renamed symbol works as the spike said. After `enola --generate .`, the renamed
method is in `.enola/facts.jsonl` with the same `inner_hash` it had before. So a stamp has to keep
its `inner_hash` itself, because `--stamps` takes only id, body hash and name.

Enola writes `.enola/` inside the repository it runs on. Not verified: what `present` means.

## Claude Code hooks

Source: the hooks reference at https://code.claude.com/docs/en/hooks.md, read on 11 December 2026.
No version or date is printed on that page. Not run against a live Claude Code here.

- Every hook gets `session_id`, `transcript_path`, `cwd`, `hook_event_name` and others on stdin.
  `transcript_path` is the session's JSONL transcript. It is written asynchronously and may lag
  behind, so `Stop` also carries `last_assistant_message`.
- **SessionStart** gets `source` (startup, resume, clear, compact, fork) and sometimes `model`.
  Plain stdout on exit 0, or `hookSpecificOutput.additionalContext`, becomes context for Claude.
  That is where the brief goes.
- **SessionEnd** gets a `reason` (clear, resume, logout, prompt_input_exit, other). It **has no
  decision control and its output reaches nobody**. Hooks share a 1.5 second budget there.
- **Stop** gets `stop_hook_active` and `last_assistant_message`. Returning
  `{"decision": "block", "reason": ...}` keeps Claude working with that reason.
- **UserPromptSubmit** gets `prompt`. **PreToolUse** gets `tool_name`, `tool_input`, `tool_use_id`.
- Exit 2 blocks where an event can block. Any other non-zero exit is a non-blocking error.
- Registration: `.claude/settings.json` → `hooks` → event → `[{matcher, hooks: [{type: "command",
  command, timeout}]}]`. Timeout is in seconds.

## What this changes in Graph B

The plan puts the debrief at session end. Claude Code cannot do that: when a session ends, nobody
is left to answer, and the hook's output is dropped. So the debrief moves to **Stop**, the pause at
the end of a turn. At most once per session, and only when the turn changed something (Enola's
change check found an added or removed edge, or a file inside a held scope was touched), the Stop
hook asks the agent to offer up to three declarations before it finishes. SessionEnd only records
the end, and leaves a marker for anything that was not offered. The next session's brief shows
that marker.
