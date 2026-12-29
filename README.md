# session-labels

Linear-style labels for your sessions in the Claude Code desktop app. Label a session in one
click, see its labels in the sidebar, and find it again among all the others.

![The Labels pane: sessions with their state, last activity and labels](docs/pane.png)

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

![The labels of a session above the message box, with the list open](docs/band.png)

Press **+ Label**, then tick a label or type a new name to create one.

### In the pane

Type `/labels`, or press **+ Label** then **All sessions**.

- **Labeled** shows the sessions that carry a label, **All** shows every session that is not
  archived. The last active come first.
- Press labels to filter. With several, only the sessions that carry all of them stay.
- Press **+ Label** on a row to label that session without opening it.
- **Edit labels** renames, recolors or deletes a label, or gives it an emoji.
- **Marks in titles** turns the dots and emojis off if you like your titles bare.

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
- **Uninstalling** leaves the marks in the titles: turn off **Marks in titles** first.
- **Labels belong to the marketplace** you installed the plugin from. Installing it from another
  one starts from an empty list.

## Contributing

Bug reports and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). What changed in
each version is in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). Not affiliated with Anthropic or Linear.
