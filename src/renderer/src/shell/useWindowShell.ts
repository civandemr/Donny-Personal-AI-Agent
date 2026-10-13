import { useEffect, useState, useSyncExternalStore } from 'react'
import { createWindowShell } from './windowShell'
import { resolveNativeMode } from './mode'

export function useWindowShell() {
  const [shell] = useState(() => createWindowShell(window.donny.window, window))
  const state = useSyncExternalStore(shell.subscribe, shell.getSnapshot)
  useEffect(() => shell.start(), [shell])
  return { state, resolution: resolveNativeMode(state, state.layout), actions: shell.actions }
}
