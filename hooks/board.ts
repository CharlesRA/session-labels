import { atom, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { AppSession, Board, Label, LabeledSession, SessionState } from '../types'
import { bareTitle, findByName, marksOf, pick, withEditedLabel, withMarks, withNewLabel } from './labels'

export const EMPTY: Board = { labels: [], sessions: [], hasDots: true }

const board = atom({ plugin: 'session-labels', key: 'board' } as const, EMPTY)
const self = atom({ plugin: 'session-labels', key: 'self' } as const, null)
const listed = atom({ plugin: 'session-labels', key: 'listed' } as const, null)

// The store: one key for the labels, one per labeled session, so that two sessions
// that change their own labels at the same time never write the same key.
const LABELS = 'labels'
const HAS_DOTS = 'hasDots'
const SESSION = 'session/'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const asLabels = (value: unknown): Label[] => (Array.isArray(value) ? (value as Label[]) : [])

const asLabeled = (value: unknown): LabeledSession | undefined =>
  isRecord(value) && Array.isArray(value.labelIds) ? (value as LabeledSession) : undefined

const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

async function loadBoard($: EngineInterface): Promise<Board> {
  const keys = (await $.store.keys()).filter(key => key.startsWith(SESSION))
  const sessions = await Promise.all(keys.map(key => $.store.get(key)))

  return {
    labels: asLabels(await $.store.get(LABELS)),
    sessions: sessions.map(asLabeled).filter(session => session !== undefined),
    hasDots: (await $.store.get(HAS_DOTS)) !== false,
  }
}

/** Copies the store into the drawing state, which redraws only what changed. */
export async function refresh($: EngineInterface): Promise<Board> {
  const next = await loadBoard($)

  return update($, board, now => (isSame(now, next) ? now : next))
}

/** Changes one key; starts over when another session wrote it in between. */
async function edit(
  $: EngineInterface,
  key: string,
  change: (value: unknown) => unknown,
): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { value, version } = await $.store.get(key, { isVersioned: true })
    const next = change(value)

    if (isSame(next, value)) {
      return
    }

    const isDone =
      next === undefined
        ? (await $.store.delete(key, { ifVersion: version })).isDeleted
        : (await $.store.set(key, next, { ifVersion: version })).isSet

    if (isDone) {
      return
    }
  }
  throw new Error(`${key} is busy`)
}

/** Calls one of the desktop app's own tools: undefined when it refuses, or outside the app. */
async function callApp(
  $: EngineInterface,
  tool: string,
  args: Record<string, unknown>,
): Promise<string[] | undefined> {
  try {
    const { content, isError } = await $.mcp.call('ccd_session_mgmt', tool, args)
    const texts = content.map(block => block.text ?? '')

    if (isError) {
      $.ui.log(`${tool}: ${texts.join(' ')}`, { to: 'debug' })

      return undefined
    }

    return texts
  } catch (error) {
    $.ui.log(`${tool}: ${String(error)}`, { to: 'debug' })

    return undefined
  }
}

const parsed = (texts: string[] | undefined): unknown => {
  for (const text of texts ?? []) {
    try {
      return JSON.parse(text)
    } catch {
      // A block of plain words: the next one may hold the JSON.
    }
  }

  return undefined
}

const asAppSession = (value: unknown): AppSession | undefined => {
  if (!isRecord(value) || typeof value.sessionId !== 'string' || typeof value.title !== 'string') {
    return undefined
  }

  const lastActivityAt = Date.parse(String(value.lastActivityAt))

  return {
    id: value.sessionId,
    title: value.title,
    isArchived: value.isArchived === true,
    ...(typeof value.link === 'string' && { link: value.link }),
    ...(typeof value.state === 'string' && { state: value.state as SessionState }),
    ...(!Number.isNaN(lastActivityAt) && { lastActivityAt }),
  }
}

async function loadSession($: EngineInterface, id: string): Promise<AppSession | undefined> {
  return asAppSession(parsed(await callApp($, 'get_session', { session_id: id })))
}

/** This session, or undefined when the app does not answer. */
export async function loadSelf($: EngineInterface): Promise<AppSession | undefined> {
  const session = await loadSession($, 'self')

  if (session !== undefined) {
    await update($, self, now => (isSame(now, session) ? now : session))
  }

  return session
}

/** Every session of the app: `list_sessions` leaves this one out, and the oldest past its limit. */
export async function loadSessions($: EngineInterface): Promise<void> {
  const own = await loadSelf($)

  if (own === undefined) {
    return
  }

  const rows = parsed(await callApp($, 'list_sessions', { include_archived: true, limit: 200 }))
  const recent = (Array.isArray(rows) ? rows : [])
    .map(asAppSession)
    .filter(session => session !== undefined)
  const known = new Set([own.id, ...recent.map(session => session.id)])
  const { sessions: labeled } = await refresh($)
  const missing = labeled.filter(session => !known.has(session.id))
  const older = await Promise.all(missing.map(session => loadSession($, session.id)))
  const sessions = [own, ...recent, ...older.filter(session => session !== undefined)]
  const at = await $.clock.now()
  // Redraws for what changed, or for the ages once a minute.
  await update($, listed, now =>
    now !== null && at - now.at < 60_000 && isSame(now.sessions, sessions) ? now : { sessions, at },
  )
}

/**
 * Changes the labels of a session and brings its title in line: with `ids => ids`, only the title.
 * Answers the labels the session then has.
 */
export async function setLabels(
  $: EngineInterface,
  sessionId: string,
  change: (ids: string[]) => string[],
): Promise<Label[]> {
  const session = await loadSession($, sessionId)

  if (session === undefined) {
    throw new Error(`the app does not know the session ${sessionId}`)
  }

  const { labels, hasDots } = await refresh($)
  const key = `${SESSION}${session.id}`
  const next = { own: [] as Label[], marks: '', oldMarks: '', title: '' }
  await edit($, key, value => {
    const held = asLabeled(value)
    next.own = pick(labels, change(held?.labelIds ?? []))
    next.marks = hasDots ? marksOf(next.own) : ''
    next.oldMarks = held?.marks ?? ''
    next.title = bareTitle(session.title, held?.marks)

    return next.own.length === 0
      ? undefined
      : {
          id: session.id,
          title: next.title,
          link: session.link,
          labelIds: next.own.map(label => label.id),
          marks: next.marks,
        }
  })

  const title = withMarks(next.title, next.marks)

  if (title !== session.title) {
    const isRenamed = await callApp($, 'set_session_title', { session_id: session.id, title })

    // The person may refuse the new title: the old marks are then still there to take off later.
    if (isRenamed === undefined) {
      await edit($, key, value => {
        const held = asLabeled(value)

        return held && { ...held, marks: next.oldMarks }
      })
    }
  }
  await refresh($)

  return next.own
}

let seenTitle: string | undefined

/**
 * The app may name a session after its labels were set, which drops the marks.
 * Runs once per new title, so that a title the person chose is not asked about again.
 */
export async function followTitle($: EngineInterface): Promise<void> {
  const own = await loadSelf($)
  // Another session may have changed the labels of this one from its pane.
  const { sessions } = await refresh($)

  if (own === undefined || own.title === seenTitle) {
    return
  }
  seenTitle = own.title

  if (sessions.some(session => session.id === own.id)) {
    await setLabels($, own.id, ids => ids)
    seenTitle = (await loadSelf($))?.title
  }
}

/** The label of this name, created when there is none. */
export async function ensureLabel($: EngineInterface, name: string): Promise<Label | undefined> {
  const id = crypto.randomUUID()
  await edit($, LABELS, value => withNewLabel(asLabels(value), name, id))
  const { labels } = await refresh($)

  return findByName(labels, name)
}

async function syncTitles($: EngineInterface, sessionIds: readonly string[]): Promise<void> {
  for (const id of sessionIds) {
    try {
      await setLabels($, id, ids => ids)
    } catch (error) {
      // A deleted session has no title to bring in line: the others still do.
      $.ui.log(String(error), { to: 'debug' })
    }
  }
}

async function sessionsWith($: EngineInterface, labelId: string): Promise<string[]> {
  const { sessions } = await refresh($)

  return sessions.filter(session => session.labelIds.includes(labelId)).map(session => session.id)
}

export async function editLabel(
  $: EngineInterface,
  id: string,
  change: Partial<Omit<Label, 'id'>>,
): Promise<void> {
  await edit($, LABELS, value => withEditedLabel(asLabels(value), id, change))
  await syncTitles($, await sessionsWith($, id))
}

export async function deleteLabel($: EngineInterface, id: string): Promise<void> {
  const affected = await sessionsWith($, id)
  await edit($, LABELS, value => asLabels(value).filter(label => label.id !== id))
  await syncTitles($, affected)
}

export async function setHasDots($: EngineInterface, hasDots: boolean): Promise<void> {
  await $.store.set(HAS_DOTS, hasDots)
  const { sessions } = await refresh($)
  await syncTitles(
    $,
    sessions.map(session => session.id),
  )
}
