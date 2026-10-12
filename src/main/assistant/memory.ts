/**
 * Personal memory seam.
 *
 * Phase 1 scaffolding ONLY: no persistence is implemented yet. When it is,
 * memory must stay local to the user's device unless the user explicitly
 * opts in to anything else.
 */
export interface MemoryEntry {
  id: number
  key: string
  value: string
  createdAt: string
}

export interface MemoryStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<MemoryEntry>
  list(): Promise<MemoryEntry[]>
}
