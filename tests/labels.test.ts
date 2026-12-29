import { expect, test } from 'claude-code/testing'

import {
  ago,
  bareTitle,
  firstEmoji,
  labelText,
  marksOf,
  nextColor,
  openCommand,
  parseLabelText,
  parseNames,
  sessionRows,
  withEditedLabel,
  withMarks,
  withNewLabel,
} from '../hooks/labels'
import type { AppSession, Board, Label } from '../types'

const review: Label = { id: 'r', name: 'Review', color: 'purple' }
const bug: Label = { id: 'b', name: 'Bug', color: 'red', emoji: '🐛' }
const later: Label = { id: 'l', name: 'Read later today', color: 'blue' }
const labels = [review, bug, later]

test('the marks of a title are its dots and emojis, and come off whole', () => {
  const marks = marksOf([review, bug])

  expect(marks).toBe('🟣🐛')
  expect(withMarks('Task detail', marks)).toBe('🟣🐛 Task detail')
  expect(withMarks('Task detail', '')).toBe('Task detail')
  expect(bareTitle('🟣🐛 Task detail', marks)).toBe('Task detail')
  expect(bareTitle('🔴🟠 Task detail')).toBe('Task detail')
})

test('a title keeps the emojis the person wrote', () => {
  expect(bareTitle('A dot 🔴 in the middle')).toBe('A dot 🔴 in the middle')
  expect(bareTitle('🚀 Launch', '🟣')).toBe('🚀 Launch')
  expect(bareTitle('🔴')).toBe('🔴')
})

test('an emoji made of several characters is taken whole', () => {
  expect(firstEmoji('use 🐛 please')).toBe('🐛')
  expect(firstEmoji('👩‍💻🚀')).toBe('👩‍💻')
  expect(firstEmoji('👍🏽')).toBe('👍🏽')
  expect(firstEmoji('🇫🇷')).toBe('🇫🇷')
  expect(firstEmoji('no emoji')).toBe(undefined)
})

test('the name field holds the emoji of a label before its name', () => {
  expect(labelText(bug)).toBe('🐛 Bug')
  expect(labelText(review)).toBe('Review')
  expect(parseLabelText(' 🚀  Launch day ')).toEqual({ emoji: '🚀', name: 'Launch day' })
  expect(parseLabelText('Launch 🚀')).toEqual({ emoji: undefined, name: 'Launch 🚀' })
  expect(parseLabelText('🚀')).toEqual({ emoji: '🚀', name: '' })
})

test('names are split on spaces, on commas, or kept whole when a label has them', () => {
  expect(parseNames('  ', labels)).toEqual([])
  expect(parseNames('review bug', labels)).toEqual(['review', 'bug'])
  expect(parseNames('read later today', labels)).toEqual(['read later today'])
  expect(parseNames('Read later today, bug', labels)).toEqual(['Read later today', 'bug'])
})

test('a label name exists once, whatever its case', () => {
  expect(withNewLabel(labels, ' BUG ', 'x')).toEqual(labels)
  expect(withNewLabel(labels, '  ', 'x')).toEqual(labels)
  expect(withNewLabel([], 'Personal', 'x')).toEqual([{ id: 'x', name: 'Personal', color: 'red' }])
  expect(withEditedLabel(labels, 'r', { name: 'bug' })).toEqual(labels)
  expect(withEditedLabel(labels, 'r', { name: ' ' })).toEqual(labels)
  expect(withEditedLabel(labels, 'b', { name: 'BUG' })[1]?.name).toBe('BUG')
})

test('a new label takes a color nobody uses yet', () => {
  expect(nextColor([])).toBe('red')
  expect(nextColor([bug])).toBe('orange')
})

test('the rows are filtered, searched, and sorted by last activity', () => {
  const board: Board = {
    labels,
    hasDots: true,
    sessions: [
      { id: '1', title: 'Old', labelIds: ['r'], marks: '🟣' },
      { id: '2', title: 'New', labelIds: ['r', 'b'], marks: '🟣🐛' },
      { id: '3', title: 'Archived', labelIds: ['r'] },
      { id: 'deleted', title: 'Deleted', labelIds: ['r'] },
    ],
  }
  const known: AppSession[] = [
    { id: '1', title: '🟣 Fix the login page', isArchived: false, lastActivityAt: 1 },
    { id: '2', title: '🟣🐛 Login redirect', isArchived: false, lastActivityAt: 2 },
    { id: '3', title: 'Archived', isArchived: true, lastActivityAt: 3 },
    { id: '4', title: 'Unlabeled', isArchived: false, lastActivityAt: 4 },
    { id: '5', title: 'Unlabeled and archived', isArchived: true, lastActivityAt: 5 },
  ]
  const ids = (view: Partial<Parameters<typeof sessionRows>[2]>) =>
    sessionRows(board, known, { tab: 'labeled', search: '', filter: [], ...view }).map(row => row.id)

  expect(ids({})).toEqual(['2', '1', '3'])
  expect(ids({ filter: ['r', 'b'] })).toEqual(['2'])
  expect(ids({ search: 'LOGIN' })).toEqual(['2', '1'])
  expect(ids({ search: 'page login' })).toEqual(['1'])
  expect(ids({ tab: 'all' })).toEqual(['4', '2', '1'])
  expect(sessionRows(board, known, { tab: 'labeled', search: '', filter: [] })[0]?.title).toBe(
    'Login redirect',
  )
})

test('an age is short', () => {
  const minute = 60_000
  const now = 1_000_000 * minute

  expect(ago(now - 1000, now)).toBe('now')
  expect(ago(now - 5 * minute, now)).toBe('5m')
  expect(ago(now - 3 * 60 * minute, now)).toBe('3h')
  expect(ago(now - 2 * 24 * 60 * minute, now)).toBe('2d')
  expect(ago(now - 21 * 24 * 60 * minute, now)).toBe('3w')
})

test('a link is opened by the system the app runs on', () => {
  expect(openCommand('macos', 'claude://x')).toEqual(['open', 'claude://x'])
  expect(openCommand('windows', 'claude://x')).toEqual([
    'rundll32',
    'url.dll,FileProtocolHandler',
    'claude://x',
  ])
  expect(openCommand('linux', 'claude://x')).toEqual(['xdg-open', 'claude://x'])
})
