# First sleep on a real commit history: zod

12 December 2026. A local clone of colinhacks/zod, read only; nothing was written to it or pushed.
The store lived in a scratch folder outside the clone.

## What was run

1. `memento history import --repo zod --since 2025-01-01 --until 2025-06-30`: 338 commits into the
   diary, verbatim as git printed them.
2. `memento sleep --window 60 --until 2025-06-30T23:59:59Z --exchange <dir>`: six windows of
   history, one look at each, one look across all six, two re-test wordings, then the morning.
3. `memento history import ... --since 2025-07-01`: the 853 commits that came after.
4. `memento sleep check --exchange <dir>`: for each proposal, up to 24 later commits that touch the
   same files, and the question whether they bear it out, contradict it, or say nothing.

The model calls went through the exchange folder. In this cloud container `claude -p` is not
signed in, so each prompt was answered by a separate Claude Sonnet agent that saw only that prompt
file and wrote only the answer file. That is close to what `claude -p --model sonnet` does on
Rodrigo's machine, but the `claude -p` path itself was not run end to end here. 26 model calls in
all, every prompt and answer kept in the diary. The model may know zod's later history from its
training, so the check against later commits is not a blind test.

## What came out

- 40 proposals: 34 from single windows, 6 across windows. None was refused by the word-for-word
  quote check: every quote was really in the commit it named.
- Re-test: 39 of 40 survived both wordings. Only one was dropped (a runtime guard drawn from a
  single small fix, which the second wording called a one-off).
- Morning: five questions, all across windows. Two are real design history (the release workflow
  that replaced a separate canary workflow; datetime parsing that made seconds optional and took
  out offset normalisation). Three are housekeeping patterns (how locales are added, ecosystem
  links arriving as small outside pull requests, one version-bump commit per release).
- Check against the 853 later commits:

  | group | proposals | borne out | contradicted | silent | no later commit |
  |---|---|---|---|---|---|
  | survived re-test | 39 | 10 | 3 | 21 | 5 |
  | dropped at re-test | 1 | 0 | 0 | 1 | 0 |
  | from a single window | 34 | 7 | 2 | 20 | 5 |
  | across windows | 6 | 3 | 1 | 2 | 0 |

- The strongest result is a contradiction. The night proposed, from the first half of 2025, that
  datetimes accept times without seconds. A later commit (036b39f4d2) makes seconds required once
  a datetime carries a time zone. That is exactly the drift the night exists to catch, found by
  checking a proposal against what came after.

## What this says about the mechanisms

- **The quote check works as a floor.** It stops invented words. It does not stop an irrelevant
  quote: several "borne out" verdicts cite a later commit that is real but beside the point (a bare
  version number, a docs line). So "contradicted" verdicts are worth reading; "borne out" ones are
  weak until a second look confirms them.
- **The re-test as built does not discriminate.** Both wordings show the model only the commits
  the proposal already chose, so it agrees with itself. With one proposal dropped there is no
  comparison group, and this run cannot say whether re-test earns its cost. A next mechanism to try:
  re-test against neighbouring commits the proposal did not choose, or ask for the claim back in
  other words and compare.
- **The morning's fixed rule favours breadth, and breadth is often housekeeping.** Ranking by how
  many windows a proposal spans lifted recurring chores above design decisions. Options: let the
  morning ask a model which questions would unblock the most (the plan's stage 6), or rank
  revisions (drift) first.
- **Commit messages are thin material on their own.** Many zod subjects are a few words. The
  windows that found the most were the ones with pull-request bodies.

## Not verified

- `claude -p` as the night's model on the owner's machine (flags checked against `claude --help`
  2.1.346, call not completed here because the container is not signed in).
- Any night run on Rodrigo's own repositories or sessions.
- Cost and time of a night through `claude -p`.
