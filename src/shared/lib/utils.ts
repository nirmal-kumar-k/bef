import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// `crypto.randomUUID()` only exists in SECURE contexts (HTTPS, or localhost) -
// on a plain-HTTP deployment (e.g. a bare-IP server with no TLS) it is simply
// undefined, and calling it throws "crypto.randomUUID is not a function",
// crashing the React render that needed an id. Local dev never hits this
// because localhost always counts as secure, so it only ever breaks in
// production. Prefer the native implementation where available; fall back to
// crypto.getRandomValues (available in non-secure contexts too) built into a
// spec-shaped v4 UUID, and finally to Math.random for ancient environments.
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    // Set the version (4) and variant (RFC 4122) bits the spec requires.
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

// Formats a Date's LOCAL calendar day as YYYY-MM-DD. Deliberately not
// `date.toISOString().split('T')[0]` - toISOString renders in UTC, so for any
// timezone ahead of UTC (e.g. IST, UTC+5:30) a local midnight Date converts to
// the PREVIOUS day in UTC, silently shifting every calendar-day string back by
// one day. Use this wherever a Date represents "which calendar day is this",
// e.g. building calendar grids, "is this today" checks, or the date a plan
// gets saved against.
export function toLocalDateString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

// The plant's calendar day (IST) as YYYY-MM-DD, for code running on the
// SERVER. toLocalDateString would use the server's own time zone, and the
// Azure VM runs on UTC - so between midnight and 05:30 IST it would still
// report yesterday. Browser code should keep using toLocalDateString.
export const BUSINESS_TIME_ZONE = 'Asia/Kolkata'

export function businessDateString(date: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date)
}

export function handleEnterToTab(e: React.KeyboardEvent) {
  if (e.key === 'Enter') {
    const target = e.target as HTMLElement;
    
    // Let textarea make new lines ONLY with Shift+Enter
    if (target.tagName.toLowerCase() === 'textarea') {
      if (!e.shiftKey) {
        e.preventDefault();
      } else {
        return;
      }
    }
    
    // Let buttons (Select triggers, Add, Save) work normally with Enter
    if (target.tagName.toLowerCase() === 'button') return;
    
    // Let dropdown items be selected normally
    if (target.closest('[role="listbox"]') || target.closest('[cmdk-list]')) return;

    e.preventDefault();
    
    const focusable = Array.from(
      document.querySelectorAll(
        'input:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex="0"]:not([tabindex="-1"])'
      )
    ) as HTMLElement[];
    
    const visibleFocusable = focusable.filter(el => el.offsetParent !== null);
    const index = visibleFocusable.indexOf(target);
    
    if (index > -1 && index + 1 < visibleFocusable.length) {
      visibleFocusable[index + 1].focus();
    }
  }
}

export function parseTimeToMinutes(timeStr: string): number {
  const [time, modifier] = timeStr.trim().split(' ')
  const [h, minutes] = time.split(':').map(Number)
  let hours = h
  if (hours === 12) {
    hours = modifier === 'AM' ? 0 : 12
  } else if (modifier === 'PM') {
    hours += 12
  }
  return hours * 60 + (minutes || 0)
}

export interface TimeSlot {
  time: string
  endTime: string
  hours: number
}

function formatMinutesToTime(mins: number): string {
  let h = Math.floor((mins % (24 * 60)) / 60)
  const m = mins % 60
  const ampm = h >= 12 ? 'PM' : 'AM'
  h = h % 12
  h = h ? h : 12 // the hour '0' should be '12'
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')} ${ampm}`
}

export function generateTimeSlots(startTime: string, endTime: string, breaks: {startTime: string, endTime: string}[] = []): TimeSlot[] {
  const startMins = parseTimeToMinutes(startTime)
  let endMins = parseTimeToMinutes(endTime)
  if (endMins <= startMins) {
    endMins += 24 * 60 // spans across midnight
  }
  
  // Parse and normalize breaks
  const normalizedBreaks = breaks.map(b => {
    let bs = parseTimeToMinutes(b.startTime)
    let be = parseTimeToMinutes(b.endTime)
    // If break falls on the next day relative to 00:00 but shift started previous day
    if (bs < startMins) bs += 24 * 60
    if (be <= bs) be += 24 * 60
    return { bs, be }
  }).sort((a, b) => a.bs - b.bs) // sort by start time
  
  const slots: TimeSlot[] = []
  let currentMins = startMins
  
  while (currentMins < endMins) {
    // Check if we are currently inside a break
    const activeBreak = normalizedBreaks.find(b => currentMins >= b.bs && currentMins < b.be)
    if (activeBreak) {
      currentMins = activeBreak.be
      continue
    }
  
    const slotStr = formatMinutesToTime(currentMins)

    let nextHourMins = currentMins + 60

    // Check if a break starts before the next hour mark
    const nextBreak = normalizedBreaks.find(b => b.bs > currentMins && b.bs < nextHourMins)
    if (nextBreak) {
      nextHourMins = nextBreak.bs
    }

    if (nextHourMins > endMins) {
      nextHourMins = endMins
    }

    const durationMins = nextHourMins - currentMins
    const durationHours = durationMins / 60

    if (durationHours > 0) {
      slots.push({ time: slotStr, endTime: formatMinutesToTime(nextHourMins), hours: durationHours })
    }

    currentMins = nextHourMins
  }
  return slots
}


// The achievable production rate for a process step is bounded by whichever is
// slower: the pattern/core-box's own rate (its inherent design complexity/cure
// time) or the machine's rate (its physical cycle capability) - a bottleneck,
// not a preference. Only one side missing just uses the other; neither set
// falls back to `fallback`.
export function resolveAvgProductionRate(patternRate: number | undefined, machineRate: number | undefined, fallback = 10): number {
  const rates = [patternRate, machineRate].filter((r): r is number => !!r && r > 0)
  if (rates.length === 0) return fallback
  return Math.min(...rates)
}

// Money for display: always exactly 2 decimals, whether the value arrives as a
// number or as the string Postgres returns for numeric columns.
export function formatMoney(v: unknown): string {
  const n = Number(v)
  return (Number.isFinite(n) ? n : 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
