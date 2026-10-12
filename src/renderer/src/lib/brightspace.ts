import type { Course } from '@shared/types'

export type BrightspaceLevel = 'assignment' | 'course' | 'home'

export interface BrightspaceTarget {
  url: string
  level: BrightspaceLevel
}

export const BRIGHTSPACE_LABELS: Record<BrightspaceLevel, string> = {
  assignment: 'Assignment link',
  course: 'Course page',
  home: 'Brightspace home'
}

function isHttps(url: string | null | undefined): url is string {
  if (!url) return false
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Three-level fallback for the "Open in Brightspace" action:
 *   1. the assignment's direct URL, else
 *   2. the associated course's Brightspace page, else
 *   3. the configured Brightspace homepage.
 * Never invents URLs — only uses stored values.
 */
export function resolveBrightspaceTarget(
  externalUrl: string | null | undefined,
  course: Course | undefined,
  homeUrl: string
): BrightspaceTarget {
  if (isHttps(externalUrl)) return { url: externalUrl, level: 'assignment' }
  if (isHttps(course?.brightspaceUrl)) return { url: course!.brightspaceUrl, level: 'course' }
  return { url: homeUrl, level: 'home' }
}
