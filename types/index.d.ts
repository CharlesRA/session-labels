export type LabelColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'brown' | 'gray'

export type Label = {
  id: string
  name: string
  color: LabelColor
  /** Drawn in titles and lists in place of the colored dot. */
  emoji?: string
}

/** A session that carries labels, as the store keeps it. */
export type LabeledSession = {
  id: string
  /** The title when last seen, without its marks. */
  title: string
  link?: string
  labelIds: string[]
  /** The dots and emojis this plugin last put at the head of the title. */
  marks?: string
}

/** What every session shares: a copy of the store, for drawing. */
export type Board = { labels: Label[]; sessions: LabeledSession[]; hasDots: boolean }

export type SessionState = 'needs_input' | 'failed' | 'working' | 'unread' | 'idle'

/** A session as the desktop app describes it. */
export type AppSession = {
  id: string
  title: string
  link?: string
  isArchived: boolean
  state?: SessionState
  /** In milliseconds since 1970. */
  lastActivityAt?: number
}

/** Where the label picker is open: above the prompt, or under a session of the pane. */
export type Picking = { at: 'band' | 'pane' | null; sessionId: string | null; query: string; round: number }

export type PaneView = {
  tab: 'labeled' | 'all'
  search: string
  filter: string[]
}

/** Where the label editor is open, and the label it changes. */
export type Editing = { at: 'band' | 'pane' | null; labelId: string | null; isDeleting: boolean }

declare module 'claude-code' {
  interface PluginState {
    'session-labels': {
      board: Board
      self: AppSession | null
      listed: { sessions: AppSession[]; at: number } | null
      picking: Picking
      view: PaneView
      editing: Editing
    }
  }
}
