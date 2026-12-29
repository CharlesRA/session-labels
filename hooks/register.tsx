import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { AppSession, Editing, Label, PaneView, Picking } from '../types'
import {
  EMPTY,
  deleteLabel,
  editLabel,
  ensureLabel,
  followTitle,
  loadSelf,
  loadSessions,
  refresh,
  setHasDots,
  setLabels,
} from './board'
import {
  COLOR_NAMES,
  COLORS,
  EMOJIS,
  ago,
  findByName,
  labelText,
  names,
  openCommand,
  parseLabelText,
  parseNames,
  pick,
  search,
  sessionRows,
  toggle,
} from './labels'
import { drawAction, drawChoice, drawMark, drawPill } from './pieces'
import type { Ui } from './pieces'

const PANE = 'session-labels'
const TOOL = 'mcp__session-labels__label_session'
const NO_APP = 'Labels need the Claude desktop app, which did not answer.'
const MAX_ROWS = 50
const CLOSED: Picking = { at: null, sessionId: null, query: '', round: 0 }
const VIEW: PaneView = { tab: 'labeled', search: '', filter: [] }
const NOT_EDITING: Editing = { at: null, labelId: null, isDeleting: false }

const STATES = {
  needs_input: { text: 'Needs you', color: 'warning' },
  failed: { text: 'Failed', color: 'error' },
  working: { text: 'Working', color: 'success' },
  unread: { text: 'Unread', color: 'suggestion' },
  idle: { text: 'Idle', color: 'inactive' },
} as const

// Declared here again, as in board.ts: the engine only follows an atom within one module.
const board = atom({ plugin: 'session-labels', key: 'board' } as const, EMPTY)
const self = atom({ plugin: 'session-labels', key: 'self' } as const, null)
const listed = atom({ plugin: 'session-labels', key: 'listed' } as const, null)
const picking = atom({ plugin: 'session-labels', key: 'picking' } as const, CLOSED)
const view = atom({ plugin: 'session-labels', key: 'view' } as const, VIEW)
const editing = atom({ plugin: 'session-labels', key: 'editing' } as const, NOT_EDITING)

/** Runs work nobody waits for: a failure only goes to the debug log. */
async function inBackground($: EngineInterface, work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work()

    return true
  } catch (error) {
    $.ui.log(String(error), { to: 'debug' })

    return false
  }
}

/** Runs what a press asked for, and says so when it fails. */
async function attempt($: EngineInterface, work: () => Promise<unknown>): Promise<void> {
  if (!(await inBackground($, work))) {
    $.ui.toast('Labels: that did not work, try again.')
  }
}

let nextLook: Timer | undefined

/** Reads the sessions again every few seconds while the pane is open, and only then. */
async function followApp($: EngineInterface): Promise<void> {
  const pane = (await $.ui.panes()).find(one => one.id === PANE)

  if (pane === undefined) {
    return
  }
  if (pane.isPlaced) {
    await inBackground($, () => loadSessions($))
  }
  nextLook?.cancel()
  nextLook = $.clock.after(5000, () => void inBackground($, () => followApp($)))
}

async function openPane($: EngineInterface): Promise<void> {
  await $.ui.open({ id: PANE, title: 'Labels' })
  await followApp($)
}

async function openSession($: EngineInterface, link: string): Promise<void> {
  const { platform } = await $.session.info()

  try {
    const { exitCode, stderr } = await $.process.run(openCommand(platform, link))

    if (exitCode !== 0) {
      throw new Error(stderr)
    }
  } catch (error) {
    $.ui.log(String(error), { to: 'debug' })
    $.ui.toast('Labels: this session could not be opened, open it from the sidebar.')
  }
}

/** Finds this session in the app, which may still be starting: tries again a few times. */
async function connect($: EngineInterface, waits: readonly number[]): Promise<void> {
  const own = await loadSelf($)
  const [wait, ...later] = waits

  if (own !== undefined) {
    await $.tool.register({
      name: 'label_session',
      title: 'Label a session',
      description:
        'Add labels to a Claude Code desktop session, or remove some: this session by default. ' +
        'The labels show above the prompt and as marks in the session title. ' +
        'Use it only when the user asks for labels. A name that no label has creates one, so ' +
        'reuse the existing names: a call with nothing to add or remove lists them.',
      inputSchema: {
        type: 'object',
        properties: {
          add: { type: 'array', items: { type: 'string' }, description: 'Label names to add.' },
          remove: { type: 'array', items: { type: 'string' }, description: 'Label names to remove.' },
          session_id: {
            type: 'string',
            description: 'Another session, by its local_… id. Leave it out for this session.',
          },
        },
      },
      searchHint: 'label tag categorize organize sessions',
    })
  } else if (wait !== undefined) {
    $.clock.after(wait, () => void inBackground($, () => connect($, later)))
  }
}

async function relabel(
  $: EngineInterface,
  sessionId: string,
  change: (ids: string[]) => string[],
): Promise<Label[]> {
  const labels = await setLabels($, sessionId, change)
  await loadSessions($)

  return labels
}

async function toggleByName($: EngineInterface, sessionId: string, name: string): Promise<Label[]> {
  const label = await ensureLabel($, name)

  return relabel($, sessionId, ids => (label === undefined ? ids : toggle(ids, label.id)))
}

const asNames = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter(one => typeof one === 'string') : []

const setPicking = ($: EngineInterface, at: Picking['at'], sessionId: string | null) =>
  update($, picking, now => ({ at, sessionId, query: '', round: now.round + 1 }))

const setEditing = ($: EngineInterface, change: Partial<Editing>) =>
  update($, editing, () => ({ ...NOT_EDITING, ...change }))

/** The field that finds or creates a label. */
function drawField(
  $: EngineInterface,
  { Input }: Ui,
  sessionId: string,
  labels: readonly Label[],
  { at, round }: Picking,
) {
  return (
    <Input
      key={`query-${round}`}
      placeholder="Pick or create a label"
      submitLabel="Add"
      autoFocus
      onInput={value => update($, picking, now => ({ ...now, query: value }))}
      onSubmit={name => submitName($, sessionId, labels, at, name)}
    />
  )
}

/** Ticks or unticks the label typed. A new one is created, then offers its colors. */
function submitName(
  $: EngineInterface,
  sessionId: string,
  labels: readonly Label[],
  at: Picking['at'],
  name: string,
): Promise<void> {
  return attempt($, async () => {
    if (name.trim() === '') {
      return
    }
    const isNew = findByName(labels, name) === undefined
    const held = await toggleByName($, sessionId, name)
    // A new round draws a new, empty field.
    await update($, picking, now => ({ ...now, query: '', round: now.round + 1 }))

    if (isNew) {
      await setEditing($, { at, labelId: findByName(held, name)?.id ?? null })
    }
  })
}

/** The labels to tick for one session, those that match what is typed. */
function drawChecklist(
  $: EngineInterface,
  ui: Ui,
  sessionId: string,
  labels: readonly Label[],
  own: readonly Label[],
  { at, query }: Picking,
) {
  const { Box } = ui
  const canCreate = query.trim() !== '' && findByName(labels, query) === undefined

  return (
    <Box gap="xs" flexWrap="wrap" alignItems="center">
      {search(labels, query).map(label =>
        drawPill(ui, {
          key: `toggle-${label.id}`,
          label,
          isOn: own.includes(label),
          isTicked: own.includes(label),
          onPress: () => attempt($, () => relabel($, sessionId, ids => toggle(ids, label.id))),
        }),
      )}
      {canCreate &&
        drawAction(ui, {
          key: 'create',
          label: `Create “${query.trim()}”`,
          isStrong: true,
          onPress: () => submitName($, sessionId, labels, at, query),
        })}
    </Box>
  )
}

/** Pick a label, then its color, its emoji or its name. */
function drawEditor(
  $: EngineInterface,
  ui: Ui,
  labels: readonly Label[],
  { at, labelId, isDeleting }: Editing,
) {
  const { Box, Input, Text } = ui
  const label = labels.find(one => one.id === labelId)
  const save = (id: string, change: Partial<Omit<Label, 'id'>>) =>
    attempt($, async () => {
      await editLabel($, id, change)
      await loadSessions($)
    })

  return (
    <Box flexDirection="column" gap="xs">
      <Box gap="sm" alignItems="center" justifyContent="space-between">
        <Box gap="xs" flexWrap="wrap" alignItems="center" flexShrink={1}>
          {labels.map(one =>
            drawPill(ui, {
              key: `edit-${one.id}`,
              label: one,
              isOn: one.id === labelId,
              onPress: () => setEditing($, { at, labelId: one.id }),
            }),
          )}
          {labels.length === 0 && <Text dimColor>No labels left.</Text>}
        </Box>
        {drawAction(ui, {
          key: 'done',
          label: 'Done',
          isStrong: true,
          onPress: () => setEditing($, NOT_EDITING),
        })}
      </Box>

      {label === undefined && labels.length > 0 && (
        <Text size="footnote" dimColor>
          Pick a label to change its color, its emoji or its name.
        </Text>
      )}
      {label !== undefined && (
        <Box gap="xs" flexWrap="wrap" alignItems="center">
          {COLOR_NAMES.map(color =>
            drawChoice(ui, {
              key: `color-${color}`,
              label: COLORS[color].name,
              text: '●',
              color: COLORS[color].hex,
              isOn: color === label.color,
              onPress: () => save(label.id, { color }),
            }),
          )}
          <Text color="promptBorder">│</Text>
          {EMOJIS.map(emoji =>
            drawChoice(ui, {
              key: `emoji-${emoji}`,
              label: emoji,
              text: emoji,
              isOn: emoji === label.emoji,
              onPress: () =>
                save(label.id, { emoji: emoji === label.emoji ? undefined : emoji }),
            }),
          )}
        </Box>
      )}
      {label !== undefined && (
        <Box gap="sm" alignItems="center" justifyContent="space-between">
          <Input
            key={`name-${label.id}`}
            value={labelText(label)}
            placeholder="An emoji if you like, then a name"
            submitLabel="Rename"
            onSubmit={text => save(label.id, parseLabelText(text))}
          />
          {isDeleting ? (
            <Box gap="xs" alignItems="center">
              {drawAction(ui, {
                key: 'delete-confirm',
                label: `Delete “${label.name}” from every session`,
                isStrong: true,
                onPress: () =>
                  attempt($, async () => {
                    await deleteLabel($, label.id)
                    await setEditing($, { at })
                    await loadSessions($)
                  }),
              })}
              {drawAction(ui, {
                key: 'delete-cancel',
                label: 'Cancel',
                onPress: () => setEditing($, { at, labelId }),
              })}
            </Box>
          ) : (
            drawAction(ui, {
              key: 'delete',
              label: 'Delete…',
              onPress: () => setEditing($, { at, labelId, isDeleting: true }),
            })
          )}
        </Box>
      )}
    </Box>
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // The labels are those of the desktop app's sessions: a terminal draws none.
    if (e.surface === 'terminal') {
      return next(e)
    }
    await $.command.register({
      name: 'label',
      description: 'Add or remove labels on this session',
      argumentHint: '[name, name…]',
      immediate: true,
    })
    await $.command.register({
      name: 'labels',
      description: 'Find sessions by label',
      immediate: true,
    })
    void inBackground($, async () => {
      await refresh($)
      await connect($, [1000, 5000, 20_000])
      // The pane of a session that restarts is still there.
      await followApp($)
    })

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    if (e.agentId === undefined && (await read($, self)) !== null) {
      void inBackground($, () => followTitle($))
    }

    return result
  })

  on('command.run', { command: 'label' }, async ($, e) => {
    const own = await loadSelf($)
    const { labels } = await refresh($)
    const typed = parseNames(e.args, labels)

    if (own === undefined) {
      return { text: NO_APP }
    }
    if (typed.length === 0) {
      await setPicking($, 'band', own.id)

      return {
        text:
          labels.length === 0
            ? 'No labels yet. Create the first one with /label <name>.'
            : `Available labels: ${names(labels)}.`,
      }
    }

    let held: Label[] = []

    for (const name of typed) {
      held = await toggleByName($, own.id, name)
    }

    return {
      text: held.length === 0 ? 'This session has no labels left.' : `Labels: ${names(held)}.`,
    }
  })

  on('command.run', { command: 'labels' }, async $ => {
    if ((await loadSelf($)) === undefined) {
      return { text: NO_APP }
    }
    await openPane($)

    return { text: 'Labels pane opened.' }
  })

  on('tool.run', { tool: TOOL }, async ($, e) => {
    const input: Record<string, unknown> = e
    const sessionId = typeof input.session_id === 'string' ? input.session_id : 'self'
    const added: string[] = []

    try {
      for (const name of asNames(input.add)) {
        const label = await ensureLabel($, name)
        added.push(...(label === undefined ? [] : [label.id]))
      }
      const { labels } = await refresh($)
      const removed = asNames(input.remove).map(name => findByName(labels, name)?.id)
      const own = await relabel($, sessionId, ids => [
        ...ids.filter(id => !removed.includes(id) && !added.includes(id)),
        ...added,
      ])

      return { result: `Labels of the session: ${names(own)}. All labels: ${names(labels)}.` }
    } catch (error) {
      return { deny: `The labels could not be changed: ${String(error)}` }
    }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const own = await read($, self)

    if (e.surface === 'terminal' || e.props.hasSurvey || own === null) {
      return next(e)
    }

    const ui = $.ui.resolve(e)
    const { Box } = ui
    const { labels, sessions } = await read($, board)
    const pickingNow = await read($, picking)
    const editingNow = await read($, editing)
    const held = pick(labels, sessions.find(session => session.id === own.id)?.labelIds ?? [])
    const open = async () => {
      await setEditing($, NOT_EDITING)
      await setPicking($, 'band', own.id)
    }

    if (pickingNow.at !== 'band') {
      return (
        <Box gap="xs" flexWrap="wrap" alignItems="center">
          {held.map(label =>
            drawPill(ui, { key: `own-${label.id}`, label, isOn: true, onPress: open }),
          )}
          {drawAction(ui, { key: 'picker', label: '+ Label', onPress: open })}
        </Box>
      )
    }
    if (editingNow.at === 'band') {
      return drawEditor($, ui, labels, editingNow)
    }

    return (
      <Box flexDirection="column" gap="sm">
        <Box gap="sm" alignItems="center" justifyContent="space-between">
          {drawField($, ui, own.id, labels, pickingNow)}
          <Box gap="xs" alignItems="center">
            {labels.length > 0 &&
              drawAction(ui, {
                key: 'edit',
                label: 'Edit',
                onPress: () => setEditing($, { at: 'band' }),
              })}
            {drawAction(ui, {
              key: 'find',
              label: 'Find sessions',
              onPress: () => attempt($, () => openPane($)),
            })}
            {drawAction(ui, {
              key: 'picker',
              label: 'Done',
              isStrong: true,
              onPress: () => setPicking($, null, null),
            })}
          </Box>
        </Box>
        {drawChecklist($, ui, own.id, labels, held, pickingNow)}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.surface === 'terminal') {
      return next(e)
    }

    const ui = $.ui.resolve(e)
    const { Box, Button, Input, Text } = ui
    const shared = await read($, board)
    const known = await read($, listed)
    const own = await read($, self)
    const pickingNow = await read($, picking)
    const editingNow = await read($, editing)
    const now = await read($, view)
    const { labels, hasDots } = shared
    const setView = (change: Partial<PaneView>) => update($, view, held => ({ ...held, ...change }))

    if (known === null) {
      return <Text dimColor>Loading the sessions…</Text>
    }
    if (editingNow.at === 'pane') {
      return (
        <Box flexDirection="column" gap="sm">
          {drawEditor($, ui, labels, editingNow)}
          <Box>
            {drawAction(ui, {
              key: 'dots',
              label: hasDots ? 'Marks in titles: on' : 'Marks in titles: off',
              onPress: () =>
                attempt($, async () => {
                  await setHasDots($, !hasDots)
                  await loadSessions($)
                }),
            })}
          </Box>
        </Box>
      )
    }

    const filter = pick(labels, now.filter).map(label => label.id)
    const rowsOf = (change: Partial<PaneView>) =>
      sessionRows(shared, known.sessions, { ...now, filter, ...change })
    const rows = rowsOf({})
    const labeled = rowsOf({ tab: 'labeled', filter: [], search: '' })
    const status = (row: AppSession) =>
      row.isArchived ? { text: 'Archived', color: 'inactive' } : STATES[row.state ?? 'idle']

    return (
      <Box flexDirection="column" gap="sm">
        <Input
          key="search"
          placeholder="Search sessions by title"
          submitLabel="Search"
          onInput={value => setView({ search: value })}
          onSubmit={value => setView({ search: value })}
        />

        <Box gap="xs" flexWrap="wrap" alignItems="center">
          {drawAction(ui, {
            key: 'tab-labeled',
            label: 'Labeled',
            isStrong: now.tab === 'labeled',
            onPress: () => setView({ tab: 'labeled' }),
          })}
          {drawAction(ui, {
            key: 'tab-all',
            label: 'All',
            isStrong: now.tab === 'all',
            onPress: () => setView({ tab: 'all' }),
          })}
          {labels.length > 0 && <Text color="promptBorder">│</Text>}
          {labels.map(label =>
            drawPill(ui, {
              key: `filter-${label.id}`,
              label,
              isOn: filter.includes(label.id),
              count: labeled.filter(row => row.labels.includes(label)).length,
              onPress: () => setView({ filter: toggle(filter, label.id) }),
            }),
          )}
        </Box>

        {rows.length === 0 && (
          <Text dimColor>
            {labeled.length === 0 && now.tab === 'labeled'
              ? 'No labeled sessions yet. Open “All” to label some, or use “+ Label” above the message box.'
              : 'No session matches.'}
          </Text>
        )}

        <Box flexDirection="column" gap="sm">
          {rows.slice(0, MAX_ROWS).map(row => {
            const { link } = row
            const isHere = row.id === own?.id
            const isPicking = pickingNow.at === 'pane' && pickingNow.sessionId === row.id
            const title = (
              <Text weight="medium" wrap="truncate-end">
                {row.title}
              </Text>
            )

            return (
              <Box key={`row-${row.id}`} flexDirection="column" gap="sm">
                <Box gap="sm" alignItems="center" justifyContent="space-between">
                  <Box flexDirection="column" flexShrink={1}>
                    {link === undefined || isHere ? (
                      title
                    ) : (
                      <Button
                        key={`open-${row.id}`}
                        label={row.title}
                        plain
                        onPress={() => openSession($, link)}
                      >
                        <Box>{title}</Box>
                      </Button>
                    )}
                    <Text size="footnote" dimColor>
                      <Text color={status(row).color}>{status(row).text}</Text>
                      {isHere && ' · This session'}
                      {row.lastActivityAt !== undefined && ` · ${ago(row.lastActivityAt, known.at)}`}
                      {row.labels.map(label => (
                        <Text>
                          {'  '}
                          {drawMark(ui, label)} {label.name}
                        </Text>
                      ))}
                    </Text>
                  </Box>
                  {drawAction(ui, {
                    key: `label-${row.id}`,
                    label: isPicking ? 'Done' : `Label “${row.title}”`,
                    text: isPicking ? 'Done' : '+',
                    isStrong: isPicking,
                    onPress: () => setPicking($, isPicking ? null : 'pane', row.id),
                  })}
                </Box>
                {isPicking && drawField($, ui, row.id, labels, pickingNow)}
                {isPicking && drawChecklist($, ui, row.id, labels, row.labels, pickingNow)}
              </Box>
            )
          })}
          {rows.length > MAX_ROWS && (
            <Text size="footnote" dimColor>
              {MAX_ROWS} of {rows.length} sessions shown: search to find the others.
            </Text>
          )}
        </Box>

        {labels.length > 0 && (
          <Box>
            {drawAction(ui, {
              key: 'edit',
              label: 'Edit labels',
              onPress: () => setEditing($, { at: 'pane' }),
            })}
          </Box>
        )}
      </Box>
    )
  })
}
