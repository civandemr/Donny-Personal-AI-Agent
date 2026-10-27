let selectedTaskId: number | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function getSelectedTaskId(): number | null {
  return selectedTaskId
}

export function setSelectedTaskId(id: number | null): void {
  if (selectedTaskId === id) return
  selectedTaskId = id
  emit()
}

export function toggleSelectedTaskId(id: number): void {
  setSelectedTaskId(selectedTaskId === id ? null : id)
}

export function subscribeTaskSelection(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function clearSelectedTaskId(): void {
  setSelectedTaskId(null)
}
