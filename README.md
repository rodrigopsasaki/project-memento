# Memento

A store an agent keeps with you. Working title.

Every session is recorded as it happens. Decisions are recorded in your own words, at the moment
you make them. An agent can ask what has been decided in a place before it acts. `AGENTS.md` says
what Memento is and the rules it keeps. `docs/decisions/` holds what has been decided about it.

## What you get today

- **Decision tools:** `where` (what is decided here), `declare` (record your decision
  in your words), `follow` (what a decision rests on) and `outcome` (did acting on it work).
- **Walk tools** let an agent start a question, explore code and history across checkouts, locate symbols, connect evidence, and leave a portrait or an open question.
- **A brief** when a Claude Code session starts.
- **One debrief per session.** After a turn that changed the code's structure, or touched a file
  a decision covers, the agent may offer up to three decisions to record. Say yes, edit or no. A no
  is never offered again.
- **A trial report** that compares what was offered with the decisions you noticed yourself.

Only an explicit offline sleep command can call a model. Everything it receives goes into `.memento/intake/log.jsonl`
in the repository, which git ignores.

## Install

You need Node 22 or later and Git. Building the source package uses pnpm. Enola 0.5.7 supplies working-tree symbol lookups and structural change hooks.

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

## Install the CLI from a local package

From this checkout, run `pnpm install --frozen-lockfile` and `pnpm pack`. The pack step builds the executable.
In a tools directory, run `npm install /absolute/path/to/memento-0.0.0.tgz`. Use its
`node_modules/.bin/memento` executable from the repository where you want the hooks.
Run `memento install` to preview, then `memento install --yes` to apply
(using the full executable path if it is outside your PATH).

## Investigate across repositories

Use one shared directory for the walks that belong together. Run the following in each participating
checkout, pointing both at the same directory. Each project's decisions and hooks stay scoped to that
checkout. The shared directory can live outside every repository.

```sh
memento install --yes --walk-root ~/memento-walks
```

Claude Code uses the installed MCP configuration. Other stdio MCP clients can launch
`memento mcp --root /absolute/path/to/checkout --walk-root /absolute/shared/directory`.
Agents with a shell can inspect the same schemas with `memento tools` and call them directly:

```sh
memento call start_walk '{"question":"Where does the reader choose the unit?"}' --walk-root ~/memento-walks
```

Use the IDs returned by each call. In MCP the following are individual tools.

| Tool | When to use it |
| --- | --- |
| `start_walk` | Open an investigation with a question. |
| `climb` | Give a walk ID and the next question. Optionally name the relation family in `via`. Start at a Git tree, open a file, search for a literal `term`, inspect file history or read a commit message. Give `from` to branch from any earlier step. Give a local checkout path in `repository` to cross repositories. |
| `connect_steps` | Link two visited steps, within or across walks. Explain the shared concern in `reason`. |
| `walk_note` | Attach an agent observation, hypothesis, open question, dead end or portrait to a walk or step. |
| `recall_walk` | List walks, search questions and notes, or resume by walk or step ID. A step ID retrieves saved evidence after the checkout moves or disappears. |

A climb reads a committed revision by default. A child inherits its parent's revision in the same
checkout. A new checkout starts at HEAD. Use `view: "symbol"` with a name in `term` for an Enola
working-tree stamp. Memento labels that evidence separately. Git views return up to 60 rows at a
time and a next offset. A visit to the same path at the same revision in the same checkout reveals
earlier walks through it. Use an explicit link when the same concern spans different paths or revisions.

Run `memento sleep walks --root ~/memento-walks` to digest visited walks and their notes. Add
`--exchange /path/to/exchange` for a file-based model exchange. A hint must cite steps from at
least two walks. `recall_walk` shows those citations. The next agent decides whether the hint helps.
History sleep remains available with `memento sleep`.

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
