# Contributing

Thanks for helping. For a bug, open an issue with your system, your Claude Code version
(`claude --version`) and what you expected. For a new feature, open an issue first so we agree on
it before you write it.

## Check your change

You need Claude Code 2.1.358 or later. There is nothing else to install.

```bash
claude plugin validate . --strict
claude plugin test .
```

Both run on every pull request. The tests play the desktop app with fictional sessions, so they
need no account.

## Try it in the app

```bash
claude plugin marketplace add /path/to/your/clone
claude plugin install session-labels@session-labels
```

After a change, raise `version` in `.claude-plugin/plugin.json`, run
`claude plugin update session-labels@session-labels`, and restart the app: a plugin only updates
when its version changes.

## Where things are

| | |
|---|---|
| `hooks/labels.ts` | What labels are: names, colors, marks, filters. Pure functions, no call to the app |
| `hooks/board.ts` | The storage, and the sessions of the app |
| `hooks/register.tsx` | The band, the pane, the commands and Claude's tool |
| `hooks/pieces.tsx` | How a label, an action and a color look |
| `types/index.d.ts` | The shapes they share |

## Good habits here

- A change of behavior comes with a test.
- Losing someone's labels is the worst bug this plugin can have. When the app does not answer,
  hide things, never delete them.
- Add a line to `CHANGELOG.md`.
