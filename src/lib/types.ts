export type Vote = 'guilty' | 'not_guilty'

export type Player = {
  id: string
  name: string
  ig: string | null
  x: string | null
  sc: string | null
  tt: string | null
  record: number
  best: number
  played: number
  seen: string[]
}

export type CaseData = {
  id: string
  title: string
  charge: string
  summary: string
  victim: string
  timeline: [string, string][]
  scene: string
  persons: [string, string, string][]
  exhibits: [string, 'p' | 'd', string][]
  prosecution: string
  defence: string
}

export type Room = {
  id: string
  case_id: string
  size: number
  status: 'open' | 'deliberating' | 'done'
  correct: boolean | null
  started_at: string | null
  closed_at: string | null
}

export type Seat = {
  room_id: string
  player_id: string
  vote: Vote | null
  final: boolean
  scored: boolean
  left: boolean
  joined_at: string
}

export type Message = {
  id: number
  room_id: string
  player_id: string
  text: string
  created_at: string
}

export const HANDLE_RE = /^[A-Za-z0-9._]{1,30}$/
export const cleanHandle = (h: string) => h.trim().replace(/^@/, '')
