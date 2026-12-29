import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Label } from '../types'

const review: Label = { id: 'r', name: 'Review', color: 'purple' }
const bug: Label = { id: 'b', name: 'Bug', color: 'red' }

type Row = { sessionId: string; title: string; link: string; isArchived: boolean }

const row = (id: string, title: string): Row => ({
  sessionId: id,
  title,
  link: `claude://session/${id}`,
  isArchived: false,
})

/** The desktop app beneath the mod: its sessions, and what the mod opened. */
const app = (on: On, stored: Record<string, unknown> = {}) => {
  const rows = [row('own', 'Catppuccin theme'), row('other', 'Task detail')]
  const opened: string[] = []
  const answer = (value: unknown) => ({
    value: { content: [{ type: 'text', text: JSON.stringify(value) }], isError: false },
  })
  mock.store(on, stored)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('mcp.call', (_, e) => {
    if (e.tool === 'get_session') {
      return answer(rows[0])
    }
    if (e.tool === 'list_sessions') {
      return answer(rows.slice(1))
    }
    const target = rows.find(one => one.sessionId === e.args.session_id)

    if (target !== undefined) {
      target.title = String(e.args.title)
    }

    return answer({ ok: true })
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

  const rename = (title: string) => {
    rows[0] = row('own', title)
  }

  return { opened, rename, titles: () => rows.map(one => one.title) }
}

/** Lets the work a hook left running finish, for a second at most. */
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

test('/label creates the labels, sets them and puts their dots in the title', async ($, on) => {
  const { titles } = app(on)
  await start($)

  expect((await run($, 'label', 'review bug')).text).toBe('Labels: review, bug.')
  expect(titles()[0]).toBe('🔴🟠 Catppuccin theme')

  expect((await run($, 'label', 'REVIEW')).text).toBe('Labels: bug.')
  expect(titles()[0]).toBe('🟠 Catppuccin theme')

  await run($, 'label', 'bug')
  expect(titles()).toEqual(['Catppuccin theme', 'Task detail'])
})

test('the band shows the badges, and its list ticks or creates a label', async ($, on) => {
  const { titles } = app(on, { labels: [review, bug] })
  await start($)
  await run($, 'label', 'review')
  const ui = await mountBand($)

  expect((await ui.find({ key: 'own-r' }))?.text).toContain('Review')
  expect(await ui.find({ key: 'own-b' })).toBe(undefined)

  await ui.press({ key: 'picker' })
  await ui.press({ key: 'toggle-b' })
  expect((await ui.find({ key: 'own-b' }))?.text).toContain('Bug')
  expect(titles()[0]).toBe('🟣🔴 Catppuccin theme')

  await ui.press({ key: 'toggle-r' })
  expect(await ui.find({ key: 'own-r' })).toBe(undefined)

  const field = await ui.find({ type: 'Input' })
  await ui.input({ key: field?.key ?? '', text: 'Personal' })
  expect(await ui.find({ type: 'Button', text: /Personal/ })).toBeDefined()
  await ui.unmount()
})

test('the pane filters the sessions and opens the one pressed', async ($, on) => {
  const { opened } = app(on, {
    labels: [review, bug],
    'session/own': { id: 'own', title: 'Catppuccin theme', labelIds: ['b'] },
    'session/other': { id: 'other', title: 'Old title', labelIds: ['r'] },
  })
  await start($)
  await run($, 'labels')
  const ui = await mountPane($)

  expect((await ui.find({ key: 'open-other' }))?.props.label).toBe('Task detail')
  expect(await ui.find({ type: 'Text', text: 'Catppuccin theme' })).toBeDefined()

  await ui.press({ key: 'filter-r' })
  expect(await ui.find({ type: 'Text', text: 'Catppuccin theme' })).toBe(undefined)

  await ui.press({ key: 'open-other' })
  expect(opened).toEqual(['open claude://session/other'])
  await ui.unmount()
})

test('the pane renames, recolors and deletes a label everywhere', async ($, on) => {
  const { titles } = app(on, {
    labels: [review],
    'session/other': { id: 'other', title: 'Task detail', labelIds: ['r'] },
  })
  await start($)
  await run($, 'labels')
  const ui = await mountPane($)
  await ui.press({ key: 'edit' })
  await ui.press({ key: 'edit-r' })

  await ui.input({ key: 'name-r', text: 'To read' })
  expect((await ui.find({ key: 'filter-r' }))?.text).toContain('To read')

  await ui.press({ key: 'color-green' })
  expect(titles()[1]).toBe('🟢 Task detail')

  await ui.press({ key: 'delete' })
  await ui.press({ key: 'delete-confirm' })
  expect(await ui.find({ key: 'filter-r' })).toBe(undefined)
  expect(titles()[1]).toBe('Task detail')
  await ui.unmount()
})

test('the dots can be turned off, which cleans the titles', async ($, on) => {
  const { titles } = app(on, { labels: [review] })
  await start($)
  await run($, 'label', 'review')
  await run($, 'labels')
  const ui = await mountPane($)

  await ui.press({ key: 'dots' })
  expect(titles()[0]).toBe('Catppuccin theme')

  await ui.press({ key: 'dots' })
  expect(titles()[0]).toBe('🟣 Catppuccin theme')
  await ui.unmount()
})

test('without the desktop app, labels still work and no title is touched', async ($, on) => {
  mock.store(on)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'cli-session' }))
  on('session.cwd', () => ({ value: '/work/next' }))
  on('mcp.call', () => {
    throw new Error('no such server')
  })
  await start($)

  expect((await run($, 'label', 'bug')).text).toBe('Labels: bug.')
})

test('a title the app changes later gets its dots back at the end of the turn', async ($, on) => {
  const { titles, rename } = app(on, { labels: [review] })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await start($)
  await run($, 'label', 'review')
  rename('Linear-style labels')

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

test('a terminal session gets neither the commands nor the band', async ($, on) => {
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
