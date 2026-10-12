import { useEffect, useState, useSyncExternalStore } from 'react'
import { createWindowShell } from './windowShell'
import { resolveMode } from './mode'

export function useWindowShell() {
  const [shell] = useState(() => createWindowShell(window.donny.window, window))
  const state = useSyncExternalStore(shell.subscribe, shell.getSnapshot)
  useEffect(() => shell.start(), [shell])
  return { state, resolution: resolveMode(state, state.requestedMode), actions: shell.actions }
}
