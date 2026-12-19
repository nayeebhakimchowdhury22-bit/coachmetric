import 'server-only'

// Time zones for the event picker, built on the server so the list matches between server and browser.
export function zoneList(current: string): string[] {
  let all: string[] = []
  try { all = Intl.supportedValuesOf('timeZone') } catch { all = [] }
  return [...new Set([current, 'UTC', ...all])].filter(Boolean).sort((a, b) => (a === current ? -1 : b === current ? 1 : a.localeCompare(b)))
}
