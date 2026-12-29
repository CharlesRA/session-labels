import type { ElementTable } from 'claude-code'

import type { Label } from '../types'
import { COLORS } from './labels'

export type Ui = ElementTable<'desktop' | 'mobile' | 'vscode'>

/** The dot or the emoji of a label. */
export const drawMark = ({ Text }: Ui, label: Label) =>
  label.emoji === undefined ? (
    <Text color={COLORS[label.color].hex}>●</Text>
  ) : (
    <Text>{label.emoji}</Text>
  )

type Pill = {
  key: string
  label: Label
  /** Drawn full; otherwise only its outline. */
  isOn: boolean
  /** Drawn with a tick in place of its dot or emoji. */
  isTicked?: boolean
  count?: number
  onPress: () => unknown
}

/**
 * A label to press. The app draws every plain button the same way, so labels bring their own
 * shape, and what is not a label is bare words: the two are told apart at a glance.
 */
export const drawPill = (ui: Ui, { key, label, isOn, isTicked, count, onPress }: Pill) => {
  const { Box, Button, Text } = ui

  return (
    <Button key={key} label={label.name} plain onPress={() => void onPress()}>
      <Box
        paddingX="sm"
        borderStyle="round"
        borderColor="promptBorder"
        backgroundColor={isOn ? 'promptBorder' : undefined}
      >
        <Text size="footnote" dimColor={!isOn}>
          {isTicked ? <Text color={COLORS[label.color].hex}>✓</Text> : drawMark(ui, label)}{' '}
          {label.name}
          {count !== undefined && <Text dimColor> {count}</Text>}
        </Text>
      </Box>
    </Button>
  )
}

type Action = {
  key: string
  /** What it is called; also what it shows, unless `text` says otherwise. */
  label: string
  text?: string
  isStrong?: boolean
  onPress: () => unknown
}

/** Something to do, as bare words. */
export const drawAction = (ui: Ui, { key, label, text = label, isStrong, onPress }: Action) => {
  const { Box, Button, Text } = ui

  return (
    <Button key={key} label={label} plain onPress={() => void onPress()}>
      <Box paddingX="xs">
        <Text size="footnote" dimColor={!isStrong} weight={isStrong ? 'semibold' : undefined}>
          {text}
        </Text>
      </Box>
    </Button>
  )
}

type Choice = { key: string; label: string; text: string; color?: string; isOn: boolean; onPress: () => unknown }

/** One color or one emoji among several. */
export const drawChoice = (ui: Ui, { key, label, text, color, isOn, onPress }: Choice) => {
  const { Box, Button, Text } = ui

  return (
    <Button key={key} label={label} plain onPress={() => void onPress()}>
      <Box paddingX="xs" backgroundColor={isOn ? 'promptBorder' : undefined}>
        <Text color={color}>
          {text}
        </Text>
      </Box>
    </Button>
  )
}
