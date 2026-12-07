import type { KeyboardEvent } from 'react'

export function handlePracticeEnter(event: KeyboardEvent, action: () => void) {
  if (event.key !== 'Enter' || event.defaultPrevented ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.nativeEvent.isComposing || event.keyCode === 229) return
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) action()
}
