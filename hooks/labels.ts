import type { AppSession, Label, LabelColor, LabeledSession } from '../types'

export const COLORS: Record<LabelColor, { hex: string; dot: string; name: string }> = {
  red: { hex: '#e5484d', dot: '🔴', name: 'Red' },
  orange: { hex: '#f76b15', dot: '🟠', name: 'Orange' },
  yellow: { hex: '#dd9a00', dot: '🟡', name: 'Yellow' },
  green: { hex: '#30a46c', dot: '🟢', name: 'Green' },
  blue: { hex: '#3e7bfa', dot: '🔵', name: 'Blue' },
  purple: { hex: '#8e4ec6', dot: '🟣', name: 'Purple' },
  brown: { hex: '#a18072', dot: '🟤', name: 'Brown' },
  gray: { hex: '#8b8d98', dot: '⚪', name: 'Gray' },
}

export const COLOR_NAMES = Object.keys(COLORS) as LabelColor[]

const LEADING_DOTS = /^(?:(?:🔴|🟠|🟡|🟢|🔵|🟣|🟤|⚪)\s*)+/u

export const bareTitle = (title: string): string => title.replace(LEADING_DOTS, '')

export const titleWithDots = (title: string, labels: readonly Label[]): string => {
  const dots = labels.map(label => COLORS[label.color].dot).join('')

  return dots === '' ? bareTitle(title) : `${dots} ${bareTitle(title)}`
}

const normalized = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase()

export const findByName = (labels: readonly Label[], name: string): Label | undefined =>
  labels.find(label => normalized(label.name) === normalized(name))

export const search = (labels: readonly Label[], query: string): Label[] =>
  labels.filter(label => normalized(label.name).includes(normalized(query)))

/** The labels with these ids, in the order the labels were created. */
export const pick = (labels: readonly Label[], ids: readonly string[]): Label[] =>
  labels.filter(label => ids.includes(label.id))

export const toggle = (ids: readonly string[], id: string): string[] =>
  ids.includes(id) ? ids.filter(one => one !== id) : [...ids, id]

/** The first color that the fewest labels use. */
export const nextColor = (labels: readonly Label[]): LabelColor => {
  const uses = (color: LabelColor) => labels.filter(label => label.color === color).length

  return COLOR_NAMES.reduce((best, color) => (uses(color) < uses(best) ? color : best))
}

export const withNewLabel = (labels: readonly Label[], name: string, id: string): Label[] => {
  const clean = name.trim().replace(/\s+/g, ' ')

  return clean === '' || findByName(labels, clean) !== undefined
    ? [...labels]
    : [...labels, { id, name: clean, color: nextColor(labels) }]
}

/** Another label may already hold the new name: then the label keeps its own. */
export const withRenamedLabel = (labels: readonly Label[], id: string, name: string): Label[] => {
  const clean = name.trim().replace(/\s+/g, ' ')
  const holder = findByName(labels, clean)

  return clean === '' || (holder !== undefined && holder.id !== id)
    ? [...labels]
    : labels.map(label => (label.id === id ? { ...label, name: clean } : label))
}

/**
 * The names typed after `/label`: split on commas, or on spaces when there is none.
 * A label whose name holds spaces is found whole.
 */
export const parseNames = (args: string, labels: readonly Label[]): string[] => {
  const typed = args.trim()

  if (typed === '') {
    return []
  }
  if (findByName(labels, typed) !== undefined) {
    return [typed]
  }

  return typed
    .split(typed.includes(',') ? ',' : /\s+/)
    .map(name => name.trim())
    .filter(name => name !== '')
}

export type Row = LabeledSession & { isArchived: boolean }

/** The labeled sessions that carry every label of the filter, active ones first. */
export const filterSessions = (
  sessions: readonly LabeledSession[],
  known: readonly AppSession[],
  filter: readonly string[],
): Row[] =>
  sessions
    .filter(session => filter.every(id => session.labelIds.includes(id)))
    .map(session => {
      const live = known.find(one => one.id === session.id)

      return {
        ...session,
        title: bareTitle(live?.title ?? session.title),
        link: live?.link ?? session.link,
        isArchived: live?.isArchived ?? false,
      }
    })
    .sort((a, b) => Number(a.isArchived) - Number(b.isArchived) || a.title.localeCompare(b.title))
