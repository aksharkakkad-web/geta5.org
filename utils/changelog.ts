// utils/changelog.ts
export const changelogStorageKey = 'ascendly_last_seen_changelog'

// Keep previously saved acknowledgments valid after removing these entries.
const retiredDecember5Ids = new Set([
  '2026-12-05-returning-student-sign-in',
  '2026-12-05-vocab-shuffle-and-topic-picker',
])

export type ChangelogType = 'fix' | 'feature' | 'content' | 'improvement'

export interface ChangelogEntry {
  id: string
  date: string
  type: ChangelogType
  title: string
  body: string
  highlights?: string[]
}

/**
 * Returns the list of entries the user has not seen.
 *
 * - null  → first-visit signal: caller should silently set stored = entries[0].id
 *           and render nothing. Triggered when stored is empty/null.
 * - []    → nothing new to show.
 * - [...] → unseen entries, newest-first.
 *
 * Retired IDs retain their release date as an acknowledgment cutoff.
 * Unknown IDs treat the user as fully unseen.
 */
export function findUnseen(
  entries: ChangelogEntry[],
  stored: string | null | undefined
): ChangelogEntry[] | null {
  if (!stored) return null
  if (entries.length === 0) return []
  const idx = entries.findIndex((e) => e.id === stored)
  if (idx >= 0) return entries.slice(0, idx)
  if (retiredDecember5Ids.has(stored)) return entries.filter(entry => entry.date > '2026-12-05')
  return entries
}
