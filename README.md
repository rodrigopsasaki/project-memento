# Memento

A store an agent keeps with you. Working title.

Every session is recorded as it happens. Decisions are recorded in your own words, at the moment
you make them. An agent can ask what has been decided in a place before it acts. `AGENTS.md` says
what Memento is and the rules it keeps. `docs/decisions/` holds what has been decided about it.

## What you get today

- **Four tools for the agent:** `where` (what is decided here), `declare` (record your decision
  in your words), `follow` (what a decision rests on) and `outcome` (did acting on it work).
- **A brief** when a Claude Code session starts.
- **One debrief per session.** After a turn that changed the code's structure, or touched a file
  a decision covers, the agent may offer up to three decisions to record. Say yes, edit or no. A no
  is never offered again.
- **A trial report** that compares what was offered with the decisions you noticed yourself.

No model is called by Memento itself. Everything it receives goes into `.memento/intake/log.jsonl`
in the repository, which git ignores.

## Install

You need Node 22 or later, pnpm, git and Python with pip.

1. Get Memento and build it, in any folder you like:

   ```sh
   git clone https://github.com/rodrigopsasaki/project-memento.git ~/memento
   cd ~/memento
   pnpm install
   pnpm build
   ```

2. Install Enola 0.5.7, the tool Memento uses to read code structure:

   ```sh
   pipx install enola-cli==0.5.7    # or: pip install enola-cli==0.5.7
   enola --version                  # should say: enola version 0.5.7
   which enola                      # note this path for step 3
   ```

3. In the repository where you want to use it, see what would change, then install:

   ```sh
   cd ~/code/phyxius
   node ~/memento/dist/cli.js install                         # shows the changes, writes nothing
   node ~/memento/dist/cli.js install --yes --enola "$(which enola)"
   ```

   This adds four hooks to `.claude/settings.json`, the tool server to `.mcp.json`, and `.memento/`
   and `.enola/` to `.gitignore`. Anything already in those files stays.

4. Start Claude Code in that repository. Approve the `memento` server when Claude Code asks. The
   session opens with a short brief.

To bring Memento's own decisions in, run this inside the Memento checkout once it is installed there:

```sh
node dist/cli.js import decisions docs/decisions
node dist/cli.js held
```

## During the trial

Work as usual. When the debrief offers a decision, answer it. When you notice a decision that
Memento should have offered, mark it:

```sh
node ~/memento/dist/cli.js mark "harbour code never imports lantern code" --offered no
```

Use `--offered yes` if Memento did offer it. Run these from the repository you are working in.

At any time:

```sh
node ~/memento/dist/cli.js report
```

The bars default to at least two thirds of your marked decisions offered, and at most half of
answered offers declined. To set your own:

```sh
node ~/memento/dist/cli.js bars --offered 0.7 --declines 0.4
```

## The night

Memento can digest, offline, what no single session shows. The night is the only part of Memento
that calls a model, and it does so through your own Claude Code (`claude -p`), from an empty folder
with no tools. Everything it asks and every answer it gets is kept in `.memento/intake/log.jsonl`.

To give it a repository's history to read, from the repository you work in:

```sh
node ~/memento/dist/cli.js history import --repo . --since 2025-01-01
node ~/memento/dist/cli.js sleep                 # add --model opus to choose the model
node ~/memento/dist/cli.js morning
```

`sleep` reads what is new since the last night, in windows of 40 commits, and draws proposals. A
proposal binds nothing. Each is asked again in two other wordings, and at most five survivors come
to you as morning questions. Answer each one:

```sh
node ~/memento/dist/cli.js morning answer np-345-1 yes
node ~/memento/dist/cli.js morning answer np-345-3 no
node ~/memento/dist/cli.js morning answer np-345-0 edit "Releases and canaries share one workflow"
```

A yes or your own words make it a decision in your name. A no takes it out for good. Until you
answer, agents see it only as an open question.

To see everything a night drew: `node ~/memento/dist/cli.js night`. To check what it drew against
the history that came after (import that history first): `node ~/memento/dist/cli.js sleep check`.
To use a model other than Claude Code, add `--exchange <folder>`: each prompt is written there as a
file, and the night goes on when an answer file is put beside it.

## Remove it

```sh
node ~/memento/dist/cli.js uninstall
```

This puts the settings files back exactly as they were. If you edited them since, it takes out
only Memento's entries. `.memento/` stays, because it is your record. Delete it yourself if you want.

## Develop

`pnpm gate` runs lint, typecheck, build and test. All four must pass before every commit.
