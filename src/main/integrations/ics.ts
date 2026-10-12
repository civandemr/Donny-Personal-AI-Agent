import ICAL from 'ical.js'

export interface ParsedEvent {
  uid: string
  recurrenceId: string | null
  title: string
  description: string
  allDay: boolean
  start: Date | null
  url: string | null
}

export interface ParsedCalendar {
  name: string | null
  events: ParsedEvent[]
}

export function parseIcs(raw: string): ParsedCalendar {
  let jcal: unknown
  try {
    jcal = ICAL.parse(raw)
  } catch {
    throw new Error('Invalid ICS file')
  }

  const component = new ICAL.Component(jcal as unknown as string)
  const name = (component.getFirstPropertyValue('x-wr-calname') as string | null) ?? null
  const vevents = component.getAllSubcomponents('vevent')
  const events: ParsedEvent[] = []

  for (const vevent of vevents) {
    try {
      const ev = new ICAL.Event(vevent)
      const uid = ev.uid
      if (!uid) continue

      const start = ev.startDate
      const allDay = start ? start.isDate : false
      let startDate: Date | null = null

      if (start) {
        if (start.isDate) {
          startDate = new Date(start.year, start.month - 1, start.day)
        } else {
          const local = start.convertToZone(ICAL.Timezone.localTimezone)
          startDate = local.toJSDate()
        }
      }

      const url = (vevent.getFirstPropertyValue('url') as string | null) ?? null

      const recProp = vevent.getFirstProperty('recurrence-id')
      const recValue = recProp ? recProp.getFirstValue() : null
      const recurrenceId = recValue ? String(recValue) : null

      events.push({
        uid,
        recurrenceId,
        title: ev.summary ?? 'Untitled event',
        description: ev.description ?? '',
        allDay,
        start: startDate,
        url
      })
    } catch {
      // Skip malformed events rather than failing the whole import.
    }
  }

  return { name, events }
}
