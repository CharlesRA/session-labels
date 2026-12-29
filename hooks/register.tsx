import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Label, PaneView, Picker } from '../types'
import {
  EMPTY,
  deleteLabel,
  ensureLabel,
  followTitle,
  loadAppSessions,
  loadSelf,
  recolorLabel,
  refresh,
  renameLabel,
  setHasDots,
  setOwnLabels,
} from './board'
import { COLOR_NAMES, COLORS, filterSessions, findByName, parseNames, pick, search, toggle } from './labels'

const PANE = 'session-labels'
const CLOSED: Picker = { isOpen: false, query: '', round: 0 }
const VIEW: PaneView = { filter: [], isEditing: false, editedId: null, isDeleting: false }

// Declared here again, as in board.ts: the engine only follows an atom within one module.
const board = atom({ plugin: 'session-labels', key: 'board' } as const, EMPTY)
const self = atom({ plugin: 'session-labels', key: 'self' } as const, null)
const appSessions = atom({ plugin: 'session-labels', key: 'appSessions' } as const, [])
const picker = atom({ plugin: 'session-labels', key: 'picker' } as const, CLOSED)
const pane = atom({ plugin: 'session-labels', key: 'pane' } as const, VIEW)

/** Runs what a press asked for, and says so when it fails. */
const attempt = async ($: EngineInterface, work: () => Promise<unknown>): Promise<void> => {
  try {
    await work()
  } catch (error) {
    $.ui.log(String(error), { to: 'debug' })
    $.ui.toast('Labels: that did not work, try again.')
  }
}

const openPane = async ($: EngineInterface): Promise<void> => {
  await $.ui.open({ id: PANE, title: 'Labels' })
  await refresh($)
  await loadAppSessions($)
}

// A new round draws a new, empty field.
const clearQuery = ($: EngineInterface) =>
  update($, picker, now => ({ ...now, query: '', round: now.round + 1 }))

/** Answers the labels the session then has. */
const toggleByName = async ($: EngineInterface, name: string): Promise<Label[]> => {
  const label = await ensureLabel($, name)

  return setOwnLabels($, ids => (label === undefined ? ids : toggle(ids, label.id)))
}

const names = (labels: readonly Label[]): string => labels.map(label => label.name).join(', ')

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
    void attempt($, async () => {
      await refresh($)
      await loadSelf($)
    })

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    if (e.agentId === undefined && (await read($, self)) !== null) {
      void attempt($, () => followTitle($))
    }

    return result
  })

  on('command.run', { command: 'label' }, async ($, e) => {
    const { labels } = await refresh($)
    const typed = parseNames(e.args, labels)

    if (typed.length === 0) {
      await update($, picker, now => ({ ...now, isOpen: true }))

      return {
        text:
          labels.length === 0
            ? 'No labels yet. Create the first one with /label <name>.'
            : `Available labels: ${names(labels)}.`,
      }
    }
    let own: Label[] = []

    for (const name of typed) {
      own = await toggleByName($, name)
    }

    return {
      text: own.length === 0 ? 'This session has no labels left.' : `Labels: ${names(own)}.`,
    }
  })

  on('command.run', { command: 'labels' }, async $ => {
    await openPane($)

    return { text: 'Labels pane opened.' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const own = await read($, self)

    if (e.surface === 'terminal' || e.props.hasSurvey || own === null) {
      return next(e)
    }

    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const { labels, sessions } = await read($, board)
    const { isOpen, query, round } = await read($, picker)
    const ids = sessions.find(session => session.id === own.id)?.labelIds ?? []
    const found = search(labels, query)
    const canCreate = query.trim() !== '' && findByName(labels, query) === undefined
    const setOpen = (isNowOpen: boolean) =>
      update($, picker, now => ({ isOpen: isNowOpen, query: '', round: now.round + 1 }))
    const submit = (name: string) =>
      attempt($, async () => {
        if (name.trim() !== '') {
          await toggleByName($, name)
          await clearQuery($)
        }
      })

    return (
      <Box flexDirection="column" gap="sm">
        <Box gap="sm" flexWrap="wrap" alignItems="center">
          {pick(labels, ids).map(label => (
            <Button key={`own-${label.id}`} label={label.name} onPress={() => setOpen(true)}>
              <Text color={COLORS[label.color].hex}>●</Text> {label.name}
            </Button>
          ))}
          <Button
            key="picker"
            label={isOpen ? 'Close' : '+ Label'}
            dimColor
            onPress={() => setOpen(!isOpen)}
          />
        </Box>
        {isOpen && (
          <Box gap="sm" flexWrap="wrap" alignItems="center">
            <Input
              key={`query-${round}`}
              placeholder="Search or create a label"
              submitLabel="add"
              autoFocus
              onInput={value => update($, picker, now => ({ ...now, query: value }))}
              onSubmit={submit}
            />
            {found.map(label => (
              <Button
                key={`toggle-${label.id}`}
                label={label.name}
                onPress={() => attempt($, () => setOwnLabels($, held => toggle(held, label.id)))}
              >
                <Text color={COLORS[label.color].hex}>{ids.includes(label.id) ? '✓' : '●'}</Text>{' '}
                {label.name}
              </Button>
            ))}
            {canCreate && (
              <Button
                key="create"
                label={`Create “${query.trim()}”`}
                onPress={() => submit(query)}
              />
            )}
            <Button
              key="all"
              label="All sessions"
              dimColor
              onPress={() => attempt($, () => openPane($))}
            />
          </Box>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const { labels, sessions, hasDots } = await read($, board)
    const known = await read($, appSessions)
    const own = await read($, self)
    const view = await read($, pane)
    const filter = pick(labels, view.filter).map(label => label.id)
    const rows = filterSessions(sessions, known, filter)
    const edited = labels.find(label => label.id === view.editedId)
    const setView = (change: Partial<PaneView>) => update($, pane, now => ({ ...now, ...change }))
    const open = (link: string) =>
      attempt($, async () => {
        const { exitCode, stderr } = await $.process.run(['open', link])

        if (exitCode !== 0) {
          throw new Error(stderr)
        }
      })

    if (labels.length === 0) {
      return (
        <Text dimColor>
          No labels yet. Add the first one with “+ Label”, above the message box.
        </Text>
      )
    }

    return (
      <Box flexDirection="column" gap="md">
        <Box gap="sm" flexWrap="wrap">
          {labels.map(label => (
            <Button
              key={`filter-${label.id}`}
              label={label.name}
              dimColor={filter.length > 0 && !filter.includes(label.id)}
              onPress={() => setView({ filter: toggle(filter, label.id) })}
            >
              <Text color={COLORS[label.color].hex}>{filter.includes(label.id) ? '✓' : '●'}</Text>{' '}
              {label.name}{' '}
              <Text dimColor>
                {sessions.filter(session => session.labelIds.includes(label.id)).length}
              </Text>
            </Button>
          ))}
        </Box>

        <Box flexDirection="column" gap="xs">
          {rows.length === 0 && (
            <Text dimColor>
              {filter.length === 0
                ? 'No labeled sessions.'
                : 'No session has all of these labels.'}
            </Text>
          )}
          {rows.map(row => {
            const { link } = row
            const isHere = row.id === own?.id
            const note = isHere ? 'this session' : row.isArchived ? 'archived' : ''

            return (
              <Box gap="sm" alignItems="center" flexWrap="wrap">
                {link === undefined || isHere ? (
                  <Text weight="medium">{row.title}</Text>
                ) : (
                  <Button key={`open-${row.id}`} label={row.title} onPress={() => open(link)} />
                )}
                {pick(labels, row.labelIds).map(label => (
                  <Text size="footnote">
                    <Text color={COLORS[label.color].hex}>●</Text> {label.name}
                  </Text>
                ))}
                {note !== '' && (
                  <Text size="footnote" dimColor>
                    {note}
                  </Text>
                )}
              </Box>
            )
          })}
        </Box>

        <Box gap="sm" flexWrap="wrap">
          <Button
            key="edit"
            label={view.isEditing ? 'Done' : 'Edit labels'}
            dimColor
            onPress={() =>
              setView({ isEditing: !view.isEditing, editedId: null, isDeleting: false })
            }
          />
          <Button
            key="dots"
            label={hasDots ? 'Dots in titles: on' : 'Dots in titles: off'}
            dimColor
            onPress={() => attempt($, () => setHasDots($, !hasDots))}
          />
        </Box>

        {view.isEditing && (
          <Box gap="sm" flexWrap="wrap">
            {labels.map(label => (
              <Button
                key={`edit-${label.id}`}
                label={label.name}
                dimColor={edited !== undefined && edited.id !== label.id}
                onPress={() => setView({ editedId: label.id, isDeleting: false })}
              >
                <Text color={COLORS[label.color].hex}>●</Text> {label.name}
              </Button>
            ))}
          </Box>
        )}

        {view.isEditing && edited !== undefined && (
          <Box flexDirection="column" gap="sm">
            <Input
              key={`name-${edited.id}`}
              label="Name"
              value={edited.name}
              submitLabel="rename"
              onSubmit={value => attempt($, () => renameLabel($, edited.id, value))}
            />
            <Box gap="xs" flexWrap="wrap">
              {COLOR_NAMES.map(color => (
                <Button
                  key={`color-${color}`}
                  label={COLORS[color].name}
                  dimColor={color !== edited.color}
                  onPress={() => attempt($, () => recolorLabel($, edited.id, color))}
                >
                  <Text color={COLORS[color].hex}>{color === edited.color ? '✓' : '●'}</Text>{' '}
                  {COLORS[color].name}
                </Button>
              ))}
            </Box>
            <Box gap="sm">
              {view.isDeleting ? (
                <Button
                  key="delete-confirm"
                  label={`Delete “${edited.name}” from every session`}
                  onPress={() =>
                    attempt($, async () => {
                      await deleteLabel($, edited.id)
                      await setView({ editedId: null, isDeleting: false })
                    })
                  }
                />
              ) : (
                <Button
                  key="delete"
                  label="Delete…"
                  dimColor
                  onPress={() => setView({ isDeleting: true })}
                />
              )}
              {view.isDeleting && (
                <Button
                  key="delete-cancel"
                  label="Cancel"
                  dimColor
                  onPress={() => setView({ isDeleting: false })}
                />
              )}
            </Box>
          </Box>
        )}
      </Box>
    )
  })
}
