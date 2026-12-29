# session-labels

Linear-style labels for your sessions in the Claude Code desktop app. Label a session in one
click, see its labels in the sidebar, and find it again among all the others.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pane-dark.png">
  <img src="docs/pane-light.png" width="540" alt="The Labels pane: sessions with their state, last activity and labels">
</picture>

<sub>The images on this page are drawn from what the plugin displays, with made-up sessions. The app's own style differs a little.</sub>

- **Label from anywhere.** Above the message box, in the pane, with `/label`, or by asking Claude.
- **See labels in the sidebar.** Each label puts its color, or an emoji you choose, at the head
  of the session's title.
- **Find a session.** Filter by label, search by title, and see which sessions need you. Click one
  to open it.
- **Stays on your machine.** No account, no network: the labels are a file in `~/.claude`.

## Install

```bash
claude plugin marketplace add CharlesRA/session-labels
claude plugin install session-labels@session-labels
```

Or in the app: **+** next to the message box, then Plugins, Add marketplace,
`CharlesRA/session-labels`.

The sessions you open next have the labels. Restart the app to get them in the sessions that are
already open.

Requirements: the Claude Code desktop app, with Claude Code 2.1.358 or later. The plugin does
nothing in the terminal.

## Use

### Above the message box

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/band-dark.png">
  <img src="docs/band-light.png" width="720" alt="The labels of a session above the message box, with the list open">
</picture>

Press **+ Label**, then tick a label or type a new name to create one. A new label offers its
colors right away.

To change a label later, press **Edit**, then the label:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/edit-dark.png">
  <img src="docs/edit-light.png" width="720" alt="The label editor: name, color and emoji">
</picture>

- Press a color or an emoji. Press the same emoji again to go back to the dot.
- For any other emoji, type it before the name: `🎯 Launch`.

### In the pane

Type `/labels`, or press **+ Label** then **Find sessions**.

- **Labeled** shows the sessions that carry a label, **All** shows every session that is not
  archived. The last active come first.
- Press labels to filter. With several, only the sessions that carry all of them stay.
- Press **+** on a row to label that session without opening it.
- **Edit labels** opens the same editor. **Marks in titles**, there, turns the dots and emojis off
  if you like your titles bare.

### With a command

| | |
|---|---|
| `/label bug review` | Add these labels, or remove the ones the session already has |
| `/label needs design, bug` | Use commas when a name has spaces |
| `/label` | Open the list above the message box |
| `/labels` | Open the pane |

### By asking Claude

> Label this session "bug" and "review".

Claude uses the plugin's own tool, `label_session`. It is told to label only when you ask.

## Good to know

- **Titles you wrote.** If you renamed a session yourself, the app may ask you before its title
  changes. The labels are set either way.
- **Deleted sessions** leave the pane.
- **Between sessions.** An open pane refreshes every few seconds. The labels above the message box
  catch up at the end of a turn.
- **Windows and Linux** are supported in the code but were only tried on macOS.
  [Tell me](https://github.com/CharlesRA/session-labels/issues) if something is off.
- **Uninstalling** leaves the marks in the titles: turn off **Marks in titles** first, in **Edit labels**.
- **Labels belong to the marketplace** you installed the plugin from. Installing it from another
  one starts from an empty list.

## What it can access

- **Your list of sessions**: their title, state, last activity and link. It never asks for their
  messages. It gets them from the desktop app's built-in MCP server, `ccd_session_mgmt`, and calls
  no other server.
- **Session titles**, which it changes to add or remove the marks. Turn **Marks in titles** off to
  stop that.
- **One command**, run when you press a session in the pane: your system's own opener (`open`,
  `xdg-open` or `rundll32`) with the link of that session.
- **One file** in `~/.claude/plugins/store`, where the labels are kept.
- **One tool for Claude**, `label_session`, which adds, removes and lists labels.

The plugin itself makes no network request, reads none of your project's files and starts no model call.

## Contributing

Bug reports and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). What changed in
each version is in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). Not affiliated with Anthropic or Linear.
