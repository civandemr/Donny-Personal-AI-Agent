/**
 * Clipboard helper. Writes plain text (or original Markdown) through the
 * main-process clipboard bridge — never through HTML, and never internal
 * metadata. Ignores empty content.
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof text !== 'string' || !text.trim()) return false
  await window.donny.clipboard.writeText(text)
  return true
}
