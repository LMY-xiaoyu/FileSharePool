import { getPlatformContext } from './platform'

export type AnalyticsEventName =
  | 'room_create'
  | 'room_join'
  | 'signaling_connect_success'
  | 'signaling_connect_fail'
  | 'p2p_connect_success'
  | 'p2p_connect_fail'
  | 'file_picker_open'
  | 'file_selected'
  | 'file_share_success'
  | 'file_share_fail'
  | 'download_start'
  | 'download_success'
  | 'download_fail'

export type AnalyticsPayload = Record<string, string | number | boolean | null | undefined>

interface AnalyticsEvent {
  name: AnalyticsEventName
  timestamp: number
  sessionId: string
  context: ReturnType<typeof getPlatformContext>
  payload: AnalyticsPayload
}

const SESSION_KEY = 'hikari-analytics-session'

export function hashForAnalytics(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function getFileSizeBucket(size: number) {
  if (size < 1024 * 1024) return '<1MB'
  if (size < 10 * 1024 * 1024) return '1-10MB'
  if (size < 100 * 1024 * 1024) return '10-100MB'
  if (size < 1024 * 1024 * 1024) return '100MB-1GB'
  return '>=1GB'
}

export function getFileTypeCategory(type: string, name = '') {
  const value = `${type} ${name}`.toLowerCase()
  if (value.includes('image')) return 'image'
  if (value.includes('video')) return 'video'
  if (value.includes('audio')) return 'audio'
  if (value.includes('pdf')) return 'pdf'
  if (value.includes('zip') || value.includes('rar') || value.includes('7z')) return 'archive'
  if (value.includes('text') || value.includes('document') || value.includes('word')) return 'document'
  return 'other'
}

function getSessionId() {
  if (typeof window === 'undefined') return 'server'

  try {
    const existing = sessionStorage.getItem(SESSION_KEY)
    if (existing) return existing

    const next = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
    sessionStorage.setItem(SESSION_KEY, next)
    return next
  } catch {
    return `s_${Date.now().toString(36)}`
  }
}

function sanitizePayload(payload: AnalyticsPayload = {}) {
  const sanitized: AnalyticsPayload = {}
  Object.keys(payload).forEach((key) => {
    const value = payload[key]
    if (value !== undefined) {
      sanitized[key] = value
    }
  })
  return sanitized
}

export function trackEvent(name: AnalyticsEventName, payload: AnalyticsPayload = {}) {
  if (typeof window === 'undefined') return

  const event: AnalyticsEvent = {
    name,
    timestamp: Date.now(),
    sessionId: getSessionId(),
    context: getPlatformContext(),
    payload: sanitizePayload(payload)
  }

  const endpoint = process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT
  if (endpoint) {
    const body = JSON.stringify(event)
    if (navigator.sendBeacon) {
      navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' }))
    } else {
      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true
      }).catch(() => {})
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    console.debug('[analytics]', event)
  }
}
