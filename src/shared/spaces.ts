/** Shared presentation copy; persisted Course identifiers remain unchanged. */
export const SPACE_COPY = {
  plural: 'Spaces',
  unassigned: 'No Space',
  nameRequired: 'Space name is required',
  examples: 'University, Work, Fitness, Personal Projects',
  // Main-process creation resolves an omitted color to this value; never random.
  defaultColor: '#818cf8'
} as const
