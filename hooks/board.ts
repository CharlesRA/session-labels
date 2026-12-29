import { atom, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { AppSession, Board, Label, LabelColor, LabeledSession } from '../types'
import { bareTitle, findByName, pick, titleWithDots, withNewLabel, withRenamedLabel } from './labels'

export const EMPTY: Board = { labels: [], sessions: [], hasDots: true }

const board = atom({ plugin: 'session-labels', key: 'board' } as const, EMPTY)
const self = atom({ plugin: 'session-labels', key: 'self' } as const, null)
const appSessions = atom({ plugin: 'session-labels', key: 'appSessions' } as const, [])

// The store: one key for the labels, one per labeled session, so that two sessions
// that change their own labels at the same time never write the same key.
const LABELS = 'labels'
const HAS_DOTS = 'hasDots'
const SESSION = 'session/'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const asLabels = (value: unknown): Label[] => (Array.isArray(value) ? (value as Label[]) : [])

const asSession = (value: unknown): LabeledSession | undefined =>
  isRecord(value) && Array.isArray(value.labelIds) ? (value as LabeledSession) : undefined

async function loadBoard($: EngineInterface): Promise<Board> {
  const keys = (await $.store.keys()).filter(key => key.startsWith(SESSION))
  const sessions = await Promise.all(keys.map(key => $.store.get(key)))

  return {
    labels: asLabels(await $.store.get(LABELS)),
    sessions: sessions.map(asSession).filter(session => session !== undefined),
    hasDots: (await $.store.get(HAS_DOTS)) !== false,
  }
}

/** Copies the store into the drawing state, which redraws only what changed. */
export async function refresh($: EngineInterface): Promise<Board> {
  const next = await loadBoard($)

  return update($, board, now => (JSON.stringify(now) === JSON.stringify(next) ? now : next))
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

    if (next === undefined && value === undefined) {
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
  throw new Error(`session-labels: ${key} is busy`)
}

// The desktop app's own tools. A session outside the app has none: each call then answers undefined.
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

const asAppSession = (value: unknown): AppSession | undefined =>
  isRecord(value) && typeof value.sessionId === 'string' && typeof value.title === 'string'
    ? {
        id: value.sessionId,
        title: value.title,
        isArchived: value.isArchived === true,
        ...(typeof value.link === 'string' ? { link: value.link } : {}),
      }
    : undefined

/** This session as the app knows it; where the app does not answer, by its Claude Code id and its folder. */
export async function loadSelf($: EngineInterface): Promise<AppSession> {
  const known = asAppSession(parsed(await callApp($, 'get_session', { session_id: 'self' })))
  const session = known ?? {
    id: await $.session.id(),
    title: (await $.session.cwd()).split('/').pop() ?? '',
    isArchived: false,
  }
  await update($, self, now => (JSON.stringify(now) === JSON.stringify(session) ? now : session))

  return session
}

/** This session, then the others; `list_sessions` leaves this one out. */
export async function loadAppSessions($: EngineInterface): Promise<AppSession[]> {
  const own = await loadSelf($)
  const listed = parsed(await callApp($, 'list_sessions', { include_archived: true, limit: 200 }))
  const others = (Array.isArray(listed) ? listed : [])
    .map(asAppSession)
    .filter(session => session !== undefined)
  const sessions = [own, ...others]
  await update($, appSessions, () => sessions)

  return sessions
}

/** Puts the dots of its labels at the head of each session's title, or takes them off. */
async function syncTitles(
  $: EngineInterface,
  sessions: readonly AppSession[],
  { labels, sessions: labeled, hasDots }: Board,
): Promise<void> {
  for (const session of sessions) {
    const ids = labeled.find(one => one.id === session.id)?.labelIds ?? []
    const title = titleWithDots(session.title, hasDots ? pick(labels, ids) : [])

    // Only the app names its sessions: one from a terminal has no link.
    if (session.link !== undefined && title !== session.title) {
      await callApp($, 'set_session_title', { session_id: session.id, title })
    }
  }
}

async function syncLabeledTitles($: EngineInterface, ids: readonly string[]): Promise<void> {
  const sessions = await loadAppSessions($)
  const now = await refresh($)
  await syncTitles(
    $,
    sessions.filter(session => ids.includes(session.id) && !session.isArchived),
    now,
  )
  await loadAppSessions($)
}

export async function setOwnLabels(
  $: EngineInterface,
  change: (ids: string[]) => string[],
): Promise<Label[]> {
  const own = await loadSelf($)
  await edit($, `${SESSION}${own.id}`, value => {
    const labelIds = change(asSession(value)?.labelIds ?? [])

    return labelIds.length === 0
      ? undefined
      : { id: own.id, title: bareTitle(own.title), link: own.link, labelIds }
  })
  const now = await refresh($)
  await syncTitles($, [own], now)
  await loadSelf($)

  return pick(now.labels, now.sessions.find(session => session.id === own.id)?.labelIds ?? [])
}

let seenTitle: string | undefined

/**
 * The app may name a session after its labels were set, which drops the dots.
 * Runs once per new title, so that a title the person chose is not asked about again.
 */
export async function followTitle($: EngineInterface): Promise<void> {
  const now = await refresh($)
  const own = await loadSelf($)

  if (own.title === seenTitle || !now.sessions.some(session => session.id === own.id)) {
    return
  }
  await edit($, `${SESSION}${own.id}`, value => {
    const held = asSession(value)

    return held && { ...held, title: bareTitle(own.title), link: own.link }
  })
  await syncTitles($, [own], now)
  seenTitle = (await loadSelf($)).title
}

/** The label of this name, created when there is none. */
export async function ensureLabel(
  $: EngineInterface,
  name: string,
): Promise<Label | undefined> {
  const id = crypto.randomUUID()
  await edit($, LABELS, value => withNewLabel(asLabels(value), name, id))

  return findByName((await refresh($)).labels, name)
}

export async function renameLabel($: EngineInterface, id: string, name: string): Promise<void> {
  await edit($, LABELS, value => withRenamedLabel(asLabels(value), id, name))
  await refresh($)
}

async function sessionsWith($: EngineInterface, id: string): Promise<string[]> {
  const { sessions } = await refresh($)

  return sessions.filter(session => session.labelIds.includes(id)).map(session => session.id)
}

export async function recolorLabel(
  $: EngineInterface,
  id: string,
  color: LabelColor,
): Promise<void> {
  await edit($, LABELS, value =>
    asLabels(value).map(label => (label.id === id ? { ...label, color } : label)),
  )
  await syncLabeledTitles($, await sessionsWith($, id))
}

export async function deleteLabel($: EngineInterface, id: string): Promise<void> {
  const affected = await sessionsWith($, id)

  for (const sessionId of affected) {
    await edit($, `${SESSION}${sessionId}`, value => {
      const held = asSession(value)
      const labelIds = (held?.labelIds ?? []).filter(one => one !== id)

      return labelIds.length === 0 ? undefined : { ...held, labelIds }
    })
  }
  await edit($, LABELS, value => asLabels(value).filter(label => label.id !== id))
  await syncLabeledTitles($, affected)
}

export async function setHasDots($: EngineInterface, hasDots: boolean): Promise<void> {
  await $.store.set(HAS_DOTS, hasDots)
  const { sessions } = await refresh($)
  await syncLabeledTitles(
    $,
    sessions.map(session => session.id),
  )
}
