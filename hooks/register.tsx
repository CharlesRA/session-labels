import { atom, read, update } from 'claude-code'
import type { ElementTable, EngineInterface, Register, Timer } from 'claude-code'

import type { AppSession, Label, PaneView, Picking } from '../types'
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
  firstEmoji,
  names,
  openCommand,
  parseNames,
  pick,
  search,
  sessionRows,
  toggle,
} from './labels'

const PANE = 'session-labels'
const TOOL = 'mcp__session-labels__label_session'
const NO_APP = 'Labels need the Claude desktop app, which did not answer.'
const MAX_ROWS = 50
const CLOSED: Picking = { at: null, sessionId: null, query: '', round: 0 }
const VIEW: PaneView = {
  tab: 'labeled',
  search: '',
  filter: [],
  isEditing: false,
  editedId: null,
  isDeleting: false,
}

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

type Ui = ElementTable<'desktop' | 'mobile' | 'vscode'>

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

const markOf = ({ Text }: Ui, label: Label, isOn = false) =>
  isOn ? (
    <Text color={COLORS[label.color].hex}>✓</Text>
  ) : label.emoji === undefined ? (
    <Text color={COLORS[label.color].hex}>●</Text>
  ) : (
    <Text>{label.emoji}</Text>
  )

const setPicking = ($: EngineInterface, at: Picking['at'], sessionId: string | null) =>
  update($, picking, now => ({ at, sessionId, query: '', round: now.round + 1 }))

/** The field that finds or creates a label, and the labels to tick for one session. */
function drawPicker(
  $: EngineInterface,
  ui: Ui,
  sessionId: string,
  labels: readonly Label[],
  own: readonly Label[],
  { query, round }: Picking,
) {
  const { Box, Button, Input } = ui
  const canCreate = query.trim() !== '' && findByName(labels, query) === undefined
  const submit = (name: string) =>
    attempt($, async () => {
      if (name.trim() !== '') {
        await toggleByName($, sessionId, name)
        // A new round draws a new, empty field.
        await update($, picking, now => ({ ...now, query: '', round: now.round + 1 }))
      }
    })

  return (
    <Box flexDirection="column" gap="sm">
      <Input
        key={`query-${round}`}
        placeholder="Find or create a label"
        submitLabel="Add"
        autoFocus
        onInput={value => update($, picking, now => ({ ...now, query: value }))}
        onSubmit={submit}
      />
      <Box gap="xs" flexWrap="wrap">
        {search(labels, query).map(label => (
          <Button
            key={`toggle-${label.id}`}
            label={label.name}
            onPress={() => attempt($, () => relabel($, sessionId, ids => toggle(ids, label.id)))}
          >
            {markOf(ui, label, own.includes(label))} {label.name}
          </Button>
        ))}
        {canCreate && (
          <Button
            key="create"
            label={`Create “${query.trim()}”`}
            variant="primary"
            onPress={() => submit(query)}
          />
        )}
      </Box>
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
    const { Box, Button } = ui
    const { labels, sessions } = await read($, board)
    const now = await read($, picking)
    const isOpen = now.at === 'band'
    const held = pick(labels, sessions.find(session => session.id === own.id)?.labelIds ?? [])
    const flip = () => setPicking($, isOpen ? null : 'band', own.id)

    return (
      <Box flexDirection="column" gap="sm">
        <Box gap="xs" flexWrap="wrap" alignItems="center">
          {held.map(label => (
            <Button key={`own-${label.id}`} label={label.name} onPress={flip}>
              {markOf(ui, label)} {label.name}
            </Button>
          ))}
          <Button key="picker" label={isOpen ? 'Done' : '+ Label'} dimColor onPress={flip} />
          {isOpen && (
            <Button
              key="all"
              label="All sessions"
              dimColor
              onPress={() => attempt($, () => openPane($))}
            />
          )}
        </Box>
        {isOpen && drawPicker($, ui, own.id, labels, held, now)}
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
    const now = await read($, view)
    const { labels, hasDots } = shared
    const setView = (change: Partial<PaneView>) => update($, view, held => ({ ...held, ...change }))

    if (known === null) {
      return <Text dimColor>Loading the sessions…</Text>
    }

    const filter = pick(labels, now.filter).map(label => label.id)
    const rowsOf = (change: Partial<PaneView>) =>
      sessionRows(shared, known.sessions, { ...now, filter, ...change })
    const rows = rowsOf({})
    const labeled = rowsOf({ tab: 'labeled', filter: [], search: '' })
    const edited = labels.find(label => label.id === now.editedId)

    if (now.isEditing) {
      return (
        <Box flexDirection="column" gap="md">
          <Box gap="sm" alignItems="center" justifyContent="space-between">
            <Text dimColor>
              {labels.length === 0 ? 'No labels left.' : 'Pick a label to change it.'}
            </Text>
            <Button
              key="done"
              label="Done"
              variant="primary"
              onPress={() => setView({ isEditing: false, editedId: null, isDeleting: false })}
            />
          </Box>
          <Box gap="xs" flexWrap="wrap">
            {labels.map(label => (
              <Button
                key={`edit-${label.id}`}
                label={label.name}
                dimColor={edited !== undefined && edited.id !== label.id}
                onPress={() => setView({ editedId: label.id, isDeleting: false })}
              >
                {markOf(ui, label)} {label.name}
              </Button>
            ))}
          </Box>
          {edited !== undefined && drawEditor($, ui, edited, now.isDeleting)}
        </Box>
      )
    }

    const status = (row: AppSession) =>
      row.isArchived ? { text: 'Archived', color: 'inactive' } : STATES[row.state ?? 'idle']

    return (
      <Box flexDirection="column" gap="md">
        <Input
          key="search"
          placeholder="Search sessions by title"
          onInput={value => setView({ search: value })}
          onSubmit={value => setView({ search: value })}
        />

        <Box gap="xs" flexWrap="wrap" alignItems="center">
          <Button
            key="tab-labeled"
            label="Labeled"
            dimColor={now.tab !== 'labeled'}
            onPress={() => setView({ tab: 'labeled' })}
          />
          <Button
            key="tab-all"
            label="All"
            dimColor={now.tab !== 'all'}
            onPress={() => setView({ tab: 'all' })}
          />
        </Box>

        <Box gap="xs" flexWrap="wrap" alignItems="center">
          {labels.map(label => (
            <Button
              key={`filter-${label.id}`}
              label={label.name}
              dimColor={filter.length > 0 && !filter.includes(label.id)}
              onPress={() => setView({ filter: toggle(filter, label.id) })}
            >
              {markOf(ui, label, filter.includes(label.id))} {label.name}{' '}
              <Text dimColor>{labeled.filter(row => row.labels.includes(label)).length}</Text>
            </Button>
          ))}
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

            return (
              <Box key={`row-${row.id}`} flexDirection="column" gap="xs">
                <Box gap="sm" alignItems="center" justifyContent="space-between">
                  <Box flexDirection="column" flexShrink={1}>
                    {link === undefined || isHere ? (
                      <Text weight="medium" wrap="truncate-end">
                        {row.title}
                      </Text>
                    ) : (
                      <Button
                        key={`open-${row.id}`}
                        label={row.title}
                        plain
                        onPress={() => openSession($, link)}
                      />
                    )}
                    <Text size="footnote" dimColor>
                      <Text color={status(row).color}>{status(row).text}</Text>
                      {isHere && ' · This session'}
                      {row.lastActivityAt !== undefined && ` · ${ago(row.lastActivityAt, known.at)}`}
                      {row.labels.map(label => (
                        <Text>
                          {'  '}
                          {markOf(ui, label)} {label.name}
                        </Text>
                      ))}
                    </Text>
                  </Box>
                  <Button
                    key={`label-${row.id}`}
                    label={isPicking ? 'Done' : `Label “${row.title}”`}
                    dimColor
                    onPress={() => setPicking($, isPicking ? null : 'pane', row.id)}
                  >
                    {isPicking ? 'Done' : '+'}
                  </Button>
                </Box>
                {isPicking && drawPicker($, ui, row.id, labels, row.labels, pickingNow)}
              </Box>
            )
          })}
          {rows.length > MAX_ROWS && (
            <Text size="footnote" dimColor>
              {MAX_ROWS} of {rows.length} sessions shown: search to find the others.
            </Text>
          )}
        </Box>

        <Box gap="xs" flexWrap="wrap">
          {labels.length > 0 && (
            <Button
              key="edit"
              label="Edit labels"
              dimColor
              onPress={() => setView({ isEditing: true, editedId: null, isDeleting: false })}
            />
          )}
          <Button
            key="dots"
            label={hasDots ? 'Marks in titles: on' : 'Marks in titles: off'}
            dimColor
            onPress={() =>
              attempt($, async () => {
                await setHasDots($, !hasDots)
                await loadSessions($)
              })
            }
          />
        </Box>
      </Box>
    )
  })
}

/** The name, the color, the emoji and the end of one label. */
function drawEditor($: EngineInterface, ui: Ui, label: Label, isDeleting: boolean) {
  const { Box, Button, Input, Text } = ui
  const setView = (change: Partial<PaneView>) => update($, view, now => ({ ...now, ...change }))
  const save = (change: Partial<Omit<Label, 'id'>>) =>
    attempt($, async () => {
      await editLabel($, label.id, change)
      await loadSessions($)
    })

  return (
    <Box flexDirection="column" gap="sm">
      <Input
        key={`name-${label.id}`}
        label="Name"
        value={label.name}
        submitLabel="Rename"
        onSubmit={name => save({ name })}
      />
      <Box gap="xs" flexWrap="wrap">
        {COLOR_NAMES.map(color => (
          <Button
            key={`color-${color}`}
            label={COLORS[color].name}
            dimColor={color !== label.color}
            onPress={() => save({ color })}
          >
            <Text color={COLORS[color].hex}>{color === label.color ? '✓' : '●'}</Text>{' '}
            {COLORS[color].name}
          </Button>
        ))}
      </Box>
      <Box gap="xs" flexWrap="wrap">
        <Button
          key="emoji-none"
          label="Dot"
          dimColor={label.emoji !== undefined}
          onPress={() => save({ emoji: undefined })}
        />
        {EMOJIS.map(emoji => (
          <Button
            key={`emoji-${emoji}`}
            label={emoji}
            dimColor={emoji !== label.emoji}
            onPress={() => save({ emoji })}
          />
        ))}
      </Box>
      <Input
        key={`emoji-${label.id}`}
        label="Emoji"
        placeholder="Any other emoji"
        submitLabel="Use"
        onSubmit={text => save({ emoji: firstEmoji(text) ?? label.emoji })}
      />
      <Box gap="xs">
        {isDeleting ? (
          <Button
            key="delete-confirm"
            label={`Delete “${label.name}” from every session`}
            onPress={() =>
              attempt($, async () => {
                await deleteLabel($, label.id)
                await setView({ editedId: null, isDeleting: false })
                await loadSessions($)
              })
            }
          />
        ) : (
          <Button key="delete" label="Delete…" dimColor onPress={() => setView({ isDeleting: true })} />
        )}
        {isDeleting && (
          <Button key="delete-cancel" label="Cancel" dimColor onPress={() => setView({ isDeleting: false })} />
        )}
      </Box>
    </Box>
  )
}
