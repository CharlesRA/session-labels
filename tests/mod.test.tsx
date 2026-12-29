import type { On, UiPane } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { Label } from '../types'

const TOOL = 'mcp__session-labels__label_session'
const review: Label = { id: 'r', name: 'Review', color: 'purple' }
const bug: Label = { id: 'b', name: 'Bug', color: 'red' }

type Session = {
  sessionId: string
  title: string
  link: string
  isArchived: boolean
  state: string
  lastActivityAt: string
}

const session = (id: string, title: string, minute: number): Session => ({
  sessionId: id,
  title,
  link: `claude://session/${id}`,
  isArchived: false,
  state: id === 'other' ? 'needs_input' : 'idle',
  lastActivityAt: `2026-01-01T00:0${minute}:00.000Z`,
})

type AppOptions = { stored?: Record<string, unknown>; platform?: 'macos' | 'windows' }

/** The desktop app beneath the plugin: its sessions, and what the plugin did to them. */
const app = (on: On, { stored = {}, platform = 'macos' }: AppOptions = {}) => {
  const sessions = [
    session('own', 'Catppuccin theme', 1),
    session('other', 'Task detail', 3),
    session('third', 'Release notes', 2),
  ]
  const calls: string[] = []
  const opened: string[] = []
  const tools: string[] = []
  const panes: UiPane[] = []
  let isUp = true
  let isLocked = false
  const clock = mock.clock(on, { now: Date.parse('2026-01-01T00:08:00.000Z') })
  const answer = (value: unknown, isError = false) => ({
    value: { content: [{ type: 'text', text: JSON.stringify(value) }], isError },
  })
  const find = (id: unknown) =>
    sessions.find(one => one.sessionId === (id === 'self' ? 'own' : String(id)))
  mock.store(on, stored)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('tool.register', (_, e) => {
    tools.push(e.name)

    return { value: { tool: `mcp__session-labels__${e.name}` } }
  })
  on('ui.open', (_, e) => {
    panes.push({ id: e.id, title: 'Labels', isPlaced: true, isShown: true, isFocused: false })

    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: panes }))
  on('ui.log', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '/transcript', platform } }))
  on('mcp.call', (_, e) => {
    calls.push(e.tool)

    if (!isUp) {
      throw new Error('no such server')
    }

    if (e.tool === 'list_sessions') {
      return answer(sessions.slice(1))
    }
    const target = find(e.args.session_id)

    if (target === undefined || (e.tool === 'set_session_title' && isLocked)) {
      return answer('refused', true)
    }
    if (e.tool === 'set_session_title') {
      target.title = String(e.args.title)
    }

    return answer(target)
  })
  on('process.run', (_, e) => {
    opened.push(e.argv.join(' '))

    return {
      value: {
        exitCode: 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  return {
    calls,
    clock,
    isAnswering: (isNow: boolean) => {
      isUp = isNow
    },
    closePane: () => panes.splice(0),
    lockTitles: (isNow: boolean) => {
      isLocked = isNow
    },
    opened,
    restore: (...gone: Session[]) => sessions.push(...gone),
    tools,
    remove: (id: string) => sessions.splice(sessions.findIndex(one => one.sessionId === id), 1),
    rename: (id: string, title: string) => {
      const target = find(id)

      if (target !== undefined) {
        target.title = title
      }
    },
    titles: () => sessions.map(one => one.title),
  }
}

/** Lets the work a hook left running finish. */
const settled = async (isDone: () => boolean) => {
  for (let turn = 0; turn < 10_000 && !isDone(); turn += 1) {
    await Promise.resolve()
  }
}

const start = ($: Engine) =>
  $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })

const mountBand = ($: Engine) =>
  $.ui.mount({
    plugin: 'session-labels',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 10,
      bodyColumns: 100,
      scroll: { offset: 0, bodyRows: 10 },
      view: {},
    },
  })

const mountPane = ($: Engine) =>
  $.ui.mount({
    plugin: 'session-labels',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'session-labels',
    props: {
      title: 'Labels',
      isFocused: false,
      bodyColumns: 60,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 30 },
      view: {},
    },
  })

const run = ($: Engine, command: string, args = '') =>
  $.command.run({
    command,
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 80 },
  })

const labeled = (id: string, title: string, labelIds: string[], marks = '') => ({
  [`session/${id}`]: { id, title, labelIds, marks },
})

test('/label creates the labels, sets them and marks the title', async ($, on) => {
  const { titles } = app(on)
  await start($)

  expect((await run($, 'label', 'review bug')).text).toBe('Labels: review, bug.')
  expect(titles()[0]).toBe('🔴🟠 Catppuccin theme')

  expect((await run($, 'label', 'REVIEW')).text).toBe('Labels: bug.')
  expect(titles()[0]).toBe('🟠 Catppuccin theme')

  expect((await run($, 'label', 'bug')).text).toBe('This session has no labels left.')
  expect(titles()[0]).toBe('Catppuccin theme')
})

test('the band shows the labels, and its list ticks one', async ($, on) => {
  const { titles } = app(on, { stored: { labels: [review, bug] } })
  await start($)
  await run($, 'label', 'review')
  const ui = await mountBand($)

  expect((await ui.find({ key: 'own-r' }))?.text).toContain('Review')
  expect(await ui.find({ key: 'own-b' })).toBe(undefined)

  await ui.press({ key: 'picker' })
  expect((await ui.find({ key: 'toggle-r' }))?.text).toContain('✓')
  await ui.press({ key: 'toggle-b' })
  expect((await ui.find({ key: 'toggle-b' }))?.text).toContain('✓')
  expect(titles()[0]).toBe('🟣🔴 Catppuccin theme')

  await ui.press({ key: 'toggle-r' })
  await ui.press({ key: 'picker' })
  expect(await ui.find({ key: 'own-r' })).toBe(undefined)
  expect(await ui.find({ key: 'own-b' })).toBeDefined()
  await ui.unmount()
})

test('a label created in the band offers its colors at once', async ($, on) => {
  const { titles } = app(on, { stored: { labels: [review] } })
  await start($)
  const ui = await mountBand($)
  await ui.press({ key: 'picker' })

  const field = await ui.find({ type: 'Input' })
  await ui.input({ key: field?.key ?? '', text: 'Personal' })
  expect(titles()[0]).toBe('🔴 Catppuccin theme')

  await ui.press({ key: 'color-blue' })
  expect(titles()[0]).toBe('🔵 Catppuccin theme')

  await ui.press({ key: 'done' })
  expect((await ui.find({ type: 'Button', text: /Personal/ }))?.text).toContain('✓')
  await ui.unmount()
})

test('the color of a label can be changed from the band', async ($, on) => {
  const { titles } = app(on, { stored: { labels: [review, bug] } })
  await start($)
  await run($, 'label', 'review')
  const ui = await mountBand($)
  await ui.press({ key: 'picker' })
  await ui.press({ key: 'edit' })
  expect(await ui.find({ key: 'color-blue' })).toBe(undefined)

  await ui.press({ key: 'edit-r' })
  await ui.press({ key: 'color-blue' })
  expect(titles()[0]).toBe('🔵 Catppuccin theme')

  await ui.press({ key: 'done' })
  await ui.press({ key: 'picker' })
  expect(await ui.find({ key: 'own-r' })).toBeDefined()
  await ui.unmount()
})

test('the pane filters and searches the sessions, and opens the one pressed', async ($, on) => {
  const { opened } = app(on, {
    stored: {
      labels: [review, bug],
      ...labeled('own', 'Catppuccin theme', ['b']),
      ...labeled('other', 'Old title', ['r']),
    },
  })
  await start($)
  await run($, 'labels')
  const ui = await mountPane($)

  expect((await ui.find({ key: 'open-other' }))?.props.label).toBe('Task detail')
  expect(await ui.find({ type: 'Text', text: /Needs you · 5m/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Catppuccin theme' })).toBeDefined()

  await ui.press({ key: 'filter-r' })
  expect(await ui.find({ type: 'Text', text: 'Catppuccin theme' })).toBe(undefined)
  await ui.press({ key: 'filter-r' })

  await ui.input({ key: 'search', text: 'catpp', kind: 'change' })
  expect(await ui.find({ key: 'open-other' })).toBe(undefined)
  await ui.input({ key: 'search', text: '', kind: 'change' })

  await ui.press({ key: 'open-other' })
  expect(opened).toEqual(['open claude://session/other'])
  await ui.unmount()
})

test('any session can be labeled from the pane', async ($, on) => {
  const { titles } = app(on, { stored: { labels: [review] } })
  await start($)
  await run($, 'labels')
  const ui = await mountPane($)

  expect(await ui.find({ key: 'open-third' })).toBe(undefined)
  await ui.press({ key: 'tab-all' })
  await ui.press({ key: 'label-third' })
  await ui.press({ key: 'toggle-r' })
  expect(titles()).toEqual(['Catppuccin theme', 'Task detail', '🟣 Release notes'])

  await ui.press({ key: 'tab-labeled' })
  expect(await ui.find({ key: 'open-third' })).toBeDefined()
  await ui.unmount()
})

test('a session the app does not know leaves the pane, and keeps its labels', async ($, on) => {
  const { remove, restore } = app(on, {
    stored: { labels: [review], ...labeled('other', 'Task detail', ['r']) },
  })
  const gone = remove('other')
  await start($)
  await run($, 'labels')
  const ui = await mountPane($)

  expect(await ui.find({ key: 'open-other' })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /No labeled sessions yet/ })).toBeDefined()

  restore(...gone)
  await run($, 'labels')
  expect(await ui.find({ key: 'open-other' })).toBeDefined()
  await ui.unmount()
})

test('the pane renames, recolors and deletes a label everywhere', async ($, on) => {
  const { titles } = app(on, {
    stored: { labels: [review], ...labeled('other', 'Task detail', ['r']) },
  })
  await start($)
  await run($, 'labels')
  const ui = await mountPane($)
  await ui.press({ key: 'edit' })
  await ui.press({ key: 'edit-r' })

  await ui.input({ key: 'name-r', text: 'To read' })
  expect((await ui.find({ key: 'edit-r' }))?.text).toContain('To read')

  await ui.press({ key: 'color-green' })
  expect(titles()[1]).toBe('🟢 Task detail')

  await ui.press({ key: 'emoji-🚀' })
  expect(titles()[1]).toBe('🚀 Task detail')

  await ui.press({ key: 'emoji-🚀' })
  expect(titles()[1]).toBe('🟢 Task detail')

  await ui.input({ key: 'name-r', text: '👩‍💻 Pairing' })
  expect(titles()[1]).toBe('👩‍💻 Task detail')
  expect((await ui.find({ key: 'name-r' }))?.props.value).toBe('👩‍💻 Pairing')

  await ui.input({ key: 'name-r', text: 'Pairing' })
  expect(titles()[1]).toBe('🟢 Task detail')

  await ui.press({ key: 'delete' })
  await ui.press({ key: 'delete-confirm' })
  expect(await ui.find({ key: 'edit-r' })).toBe(undefined)
  await ui.press({ key: 'done' })
  expect(await ui.find({ key: 'filter-r' })).toBe(undefined)
  expect(await ui.find({ key: 'search' })).toBeDefined()
  expect(titles()[1]).toBe('Task detail')
  await ui.unmount()
})

test('the marks can be turned off, which cleans the titles', async ($, on) => {
  const { titles } = app(on, { stored: { labels: [{ ...review, emoji: '👀' }] } })
  await start($)
  await run($, 'label', 'review')
  await run($, 'labels')
  const ui = await mountPane($)

  expect(titles()[0]).toBe('👀 Catppuccin theme')
  await ui.press({ key: 'edit' })
  await ui.press({ key: 'dots' })
  expect(titles()[0]).toBe('Catppuccin theme')
  await ui.press({ key: 'dots' })
  expect(titles()[0]).toBe('👀 Catppuccin theme')
  await ui.unmount()
})

test('Claude labels this session, or another one', async ($, on) => {
  const { titles, tools } = app(on, { stored: { labels: [review, bug] } })
  await start($)
  await settled(() => tools.length > 0)
  expect(tools).toEqual(['label_session'])

  const own = await $.tool.call({ tool: TOOL, add: ['bug', 'Idea'] })
  expect(own.result).toBe('Labels of the session: Bug, Idea. All labels: Review, Bug, Idea.')
  expect(titles()[0]).toBe('🔴🟠 Catppuccin theme')

  await $.tool.call({ tool: TOOL, remove: ['BUG'], add: ['review'] })
  expect(titles()[0]).toBe('🟣🟠 Catppuccin theme')

  await $.tool.call({ tool: TOOL, session_id: 'other', add: ['Bug'] })
  expect(titles()[1]).toBe('🔴 Task detail')

  const unknown = await $.tool.call({ tool: TOOL, session_id: 'gone', add: ['Bug'] })
  expect(JSON.stringify(unknown)).toContain('could not be changed')
})

test('the pane follows the app while it is open, and stops once closed', async ($, on) => {
  const { calls, clock, closePane, rename } = app(on, {
    stored: { labels: [review], ...labeled('other', 'Task detail', ['r']) },
  })
  const lists = () => calls.filter(tool => tool === 'list_sessions').length
  await start($)
  await run($, 'labels')
  const ui = await mountPane($)
  rename('other', 'Task detail, part 2')

  const before = lists()
  await clock.advance(5000)
  await settled(() => lists() > before)
  await ui.redraw()
  expect((await ui.find({ key: 'open-other' }))?.props.label).toBe('Task detail, part 2')

  closePane()
  const closed = lists()
  await clock.advance(60_000)
  expect(lists()).toBe(closed)
  await ui.unmount()
})

test('marks the person refused to take off are taken off later', async ($, on) => {
  const { lockTitles, titles } = app(on, { stored: { labels: [{ ...review, emoji: '👀' }, bug] } })
  await start($)
  await run($, 'label', 'review')
  expect(titles()[0]).toBe('👀 Catppuccin theme')

  lockTitles(true)
  expect((await run($, 'label', 'bug')).text).toBe('Labels: Review, Bug.')
  expect(titles()[0]).toBe('👀 Catppuccin theme')

  lockTitles(false)
  await run($, 'label', 'review')
  expect(titles()[0]).toBe('🔴 Catppuccin theme')
})

test('a title the app changes later gets its marks back at the end of the turn', async ($, on) => {
  const { titles, rename } = app(on, { stored: { labels: [review] } })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await start($)
  await run($, 'label', 'review')
  rename('own', 'Linear-style labels')

  await $.turn.complete({
    reason: 'answer',
    answer: '',
    durationMs: 1,
    isAborted: false,
    turnId: 'turn',
  })
  await settled(() => titles()[0] === '🟣 Linear-style labels')
  expect(titles()[0]).toBe('🟣 Linear-style labels')
})

test('a session opens on Windows too', async ($, on) => {
  const { opened } = app(on, {
    stored: { labels: [review], ...labeled('other', 'Task detail', ['r']) },
    platform: 'windows',
  })
  await start($)
  await run($, 'labels')
  const ui = await mountPane($)
  await ui.press({ key: 'open-other' })

  expect(opened).toEqual(['rundll32 url.dll,FileProtocolHandler claude://session/other'])
  await ui.unmount()
})

test('outside the desktop app, the commands say so and nothing is stored', async ($, on) => {
  const written: string[] = []
  mock.clock(on)
  on('store.keys', () => ({ value: [] }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', (_, e) => {
    written.push(e.key)

    return { value: { isSet: true, version: 1 } }
  })
  on('ui.panes', () => ({ value: [] }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.log', () => ({ value: undefined }))
  on('mcp.call', () => {
    throw new Error('no such server')
  })
  await start($)

  expect((await run($, 'label', 'bug')).text).toContain('need the Claude desktop app')
  expect((await run($, 'labels')).text).toContain('need the Claude desktop app')
  expect(written).toEqual([])
})

test('an app that is slow to start is asked again', async ($, on) => {
  const { clock, isAnswering, tools } = app(on)
  isAnswering(false)
  await start($)
  await clock.advance(1000)
  await settled(() => tools.length > 0)
  expect(tools).toEqual([])

  isAnswering(true)
  await clock.advance(5000)
  await settled(() => tools.length > 0)
  expect(tools).toEqual(['label_session'])
})

test('a terminal session gets neither the commands nor the tool', async ($, on) => {
  const registered: string[] = []
  mock.store(on)
  on('command.register', (_, e) => {
    registered.push(e.name)

    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  expect(registered).toEqual([])
})
