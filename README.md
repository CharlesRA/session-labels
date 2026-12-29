# session-labels

Linear-style colored labels for your sessions in the Claude Code desktop app.

```
Sidebar                     Above the message box
🟣🔴 Task detail            ● Review  ● Bug   [+ Label]
🟢 Catppuccin theme
                            “Labels” pane
                            [● Review 2] [● Bug 1] [● Personal 1]
                            Task detail     ● Review ● Bug
                            Page format     ● Review
```

## Use

- **+ Label**, above the message box: tick a label or create one.
- `/label review bug`: add or remove labels. Separate names that contain spaces with commas.
- `/labels`: open the pane to filter sessions by label, click one to open it, and rename, recolor or delete labels.
- Each label adds a dot at the head of the session's title, so you see it in the sidebar. You can turn the dots off in the pane.

## Install

```bash
claude plugin marketplace add CharlesRA/session-labels
claude plugin install session-labels@session-labels
```

In the app: **+** next to the message box, then Plugins, Add marketplace, `CharlesRA/session-labels`.

The plugin is active in the sessions you open next.

## Limits

- macOS, with Claude Code 2.1.358 or later. It does nothing in the terminal.
- If you renamed a session yourself, the app may ask you before its title changes.
- A label set in one session shows in another session's pane when you next open it, or when a turn ends there.
- Labels belong to the marketplace you installed from: installing from another one starts from scratch.

## Develop

```bash
claude plugin validate .
claude plugin test .
```

- `hooks/labels.ts`: the label logic, with no call to the app.
- `hooks/board.ts`: the storage and the app's sessions.
- `hooks/register.tsx`: the band, the commands and the pane.
