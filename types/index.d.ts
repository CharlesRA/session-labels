export type LabelColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'brown' | 'gray'

export type Label = { id: string; name: string; color: LabelColor }

/** A session that carries labels, with the title it had when last seen (without its dots). */
export type LabeledSession = { id: string; title: string; link?: string; labelIds: string[] }

/** What every session shares: a copy of the store, for drawing. */
export type Board = { labels: Label[]; sessions: LabeledSession[]; hasDots: boolean }

/** A session as the desktop app lists it. */
export type AppSession = { id: string; title: string; link?: string; isArchived: boolean }

export type Picker = { isOpen: boolean; query: string; round: number }

export type PaneView = { filter: string[]; isEditing: boolean; editedId: string | null; isDeleting: boolean }

declare module 'claude-code' {
  interface PluginState {
    'session-labels': {
      board: Board
      self: AppSession | null
      appSessions: AppSession[]
      picker: Picker
      pane: PaneView
    }
  }
}
