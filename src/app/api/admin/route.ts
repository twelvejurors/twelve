import { createHash, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'

const digest = (s: string) => createHash('sha256').update(s).digest()

function allowed(req: Request) {
  const expected = (process.env.ADMIN_PASSWORD ?? '').trim()
  const given = (req.headers.get('x-admin-password') ?? '').trim()
  if (!expected) return false
  return timingSafeEqual(digest(given), digest(expected))
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(req: Request) {
  if (!allowed(req)) return json({ error: 'Wrong password.' }, 401)

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return json({ error: 'Server is missing its Supabase settings.' }, 500)
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>

  switch (body.action) {
    case 'overview': {
      const [settings, cases, answers, stats, players, messages] = await Promise.all([
        db.from('settings').select('jury_size').eq('id', 1).maybeSingle(),
        db.from('cases').select('id, title:data->>title').order('id'),
        db.from('answers').select('case_id, verdict, explanation'),
        db.rpc('admin_case_stats'),
        db.from('players').select('*').order('created_at', { ascending: false }).limit(500),
        db
          .from('messages')
          .select('id, room_id, player_id, text, created_at')
          .order('created_at', { ascending: false })
          .limit(200),
      ])
      const err = settings.error ?? cases.error ?? answers.error ?? stats.error ?? players.error ?? messages.error
      if (err) return json({ error: err.message }, 500)
      return json({
        jury_size: settings.data?.jury_size ?? 12,
        cases: cases.data,
        answers: answers.data,
        stats: stats.data,
        players: players.data,
        messages: messages.data,
      })
    }
    case 'set_size': {
      const n = Number(body.size)
      if (!Number.isInteger(n) || n < 1 || n > 12) return json({ error: 'Jury size must be 1 to 12.' }, 400)
      const { error } = await db.rpc('admin_set_jury_size', { n })
      return error ? json({ error: error.message }, 500) : json({ ok: true })
    }
    case 'delete_message': {
      const id = Number(body.id)
      if (!Number.isInteger(id)) return json({ error: 'Bad message id.' }, 400)
      const { error } = await db.from('messages').delete().eq('id', id)
      return error ? json({ error: error.message }, 500) : json({ ok: true })
    }
    case 'remove_player': {
      const id = String(body.id ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Bad player id.' }, 400)
      // Removes the row, the seats and the messages, then the anonymous account itself.
      const { error } = await db.from('players').delete().eq('id', id)
      if (error) return json({ error: error.message }, 500)
      await db.auth.admin.deleteUser(id)
      return json({ ok: true })
    }
    default:
      return json({ error: 'Unknown action.' }, 400)
  }
}
