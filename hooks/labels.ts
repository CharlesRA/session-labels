import type { AppSession, Board, Label, LabelColor, PaneView } from '../types'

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

export const EMOJIS = ['🐛', '🚀', '🔥', '👀', '✅', '🧪', '📌', '💡']

const LEADING_DOTS = /^(?:(?:🔴|🟠|🟡|🟢|🔵|🟣|🟤|⚪)\s*)+/u

const EMOJI =
  /\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*/u

/** The first emoji of a text, whole: a flag, a skin tone or a joined one is several characters. */
export const firstEmoji = (text: string): string | undefined => EMOJI.exec(text)?.[0]

/** What the name field of a label holds: its emoji, if any, then its name. */
export const labelText = ({ emoji, name }: Label): string => (emoji === undefined ? name : `${emoji} ${name}`)

/** The reverse of `labelText`: an emoji at the start is the label's, the rest is its name. */
export const parseLabelText = (text: string): { emoji: string | undefined; name: string } => {
  const typed = text.trim()
  const emoji = firstEmoji(typed)

  return emoji !== undefined && typed.startsWith(emoji)
    ? { emoji, name: typed.slice(emoji.length).trim() }
    : { emoji: undefined, name: typed }
}

/** What stands for the labels at the head of a title. */
export const marksOf = (labels: readonly Label[]): string =>
  labels.map(label => label.emoji ?? COLORS[label.color].dot).join('')

/** The title without the marks this plugin put there, or without any leading dots. */
export const bareTitle = (title: string, marks = ''): string => {
  const rest = marks !== '' && title.startsWith(marks) ? title.slice(marks.length).trimStart() : title

  return rest.replace(LEADING_DOTS, '') || title
}

export const withMarks = (title: string, marks: string): string =>
  marks === '' ? title : `${marks} ${title}`

const clean = (text: string): string => text.trim().replace(/\s+/g, ' ')

const normalized = (text: string): string => clean(text).toLowerCase()

export const findByName = (labels: readonly Label[], name: string): Label | undefined =>
  labels.find(label => normalized(label.name) === normalized(name))

export const search = (labels: readonly Label[], query: string): Label[] =>
  labels.filter(label => normalized(label.name).includes(normalized(query)))

/** The labels with these ids, in the order the labels were created. */
export const pick = (labels: readonly Label[], ids: readonly string[]): Label[] =>
  labels.filter(label => ids.includes(label.id))

export const toggle = (ids: readonly string[], id: string): string[] =>
  ids.includes(id) ? ids.filter(one => one !== id) : [...ids, id]

export const names = (labels: readonly Label[]): string =>
  labels.length === 0 ? 'none' : labels.map(label => label.name).join(', ')

/** The first color that the fewest labels use. */
export const nextColor = (labels: readonly Label[]): LabelColor => {
  const uses = (color: LabelColor) => labels.filter(label => label.color === color).length

  return COLOR_NAMES.reduce((best, color) => (uses(color) < uses(best) ? color : best))
}

export const withNewLabel = (labels: readonly Label[], name: string, id: string): Label[] =>
  clean(name) === '' || findByName(labels, name) !== undefined
    ? [...labels]
    : [...labels, { id, name: clean(name), color: nextColor(labels) }]

/** Another label may already hold the new name, or the name be blank: then the label keeps its own. */
export const withEditedLabel = (
  labels: readonly Label[],
  id: string,
  { name, ...change }: Partial<Omit<Label, 'id'>>,
): Label[] => {
  const holder = name === undefined ? undefined : findByName(labels, name)
  const isFree = holder === undefined || holder.id === id
  const renamed = name !== undefined && clean(name) !== '' && isFree ? { name: clean(name) } : {}

  return labels.map(label => (label.id === id ? { ...label, ...change, ...renamed } : label))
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

export type Row = AppSession & { labels: Label[] }

/**
 * The sessions the pane lists, last active first and archived ones last. A session the app no
 * longer knows is left out, but its labels stay in the store: the app may only be slow to answer.
 */
export const sessionRows = (
  { labels, sessions: labeled }: Board,
  known: readonly AppSession[],
  { tab, search: query, filter }: Pick<PaneView, 'tab' | 'search' | 'filter'>,
): Row[] => {
  const words = normalized(query).split(' ')

  return known
    .map(session => {
      const held = labeled.find(one => one.id === session.id)

      return {
        ...session,
        title: bareTitle(session.title, held?.marks),
        labels: pick(labels, held?.labelIds ?? []),
      }
    })
    .filter(row => (tab === 'labeled' ? row.labels.length > 0 : !row.isArchived))
    .filter(row => filter.every(id => row.labels.some(label => label.id === id)))
    .filter(row => words.every(word => normalized(row.title).includes(word)))
    .sort(
      (a, b) =>
        Number(a.isArchived) - Number(b.isArchived) ||
        (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0),
    )
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** How long ago, as short as a list needs it: `now`, `5m`, `3h`, `2d`, `6w`. */
export const ago = (at: number, now: number): string => {
  const past = now - at

  if (past < MINUTE) {
    return 'now'
  }
  if (past < HOUR) {
    return `${Math.floor(past / MINUTE)}m`
  }
  if (past < DAY) {
    return `${Math.floor(past / HOUR)}h`
  }

  return past < 14 * DAY ? `${Math.floor(past / DAY)}d` : `${Math.floor(past / (7 * DAY))}w`
}

/** The command that hands a link to the system, which gives it to the app. */
export const openCommand = (platform: string | undefined, link: string): string[] => {
  if (platform === 'windows') {
    return ['rundll32', 'url.dll,FileProtocolHandler', link]
  }

  return [platform === 'macos' ? 'open' : 'xdg-open', link]
}
