'use client'

import { useState } from 'react'
import { getSupabase } from '@/lib/supabase'
import { HANDLE_RE, cleanHandle, type Player } from '@/lib/types'

const FIELDS = [
  ['ig', 'Instagram'],
  ['x', 'X'],
  ['sc', 'Snapchat'],
  ['tt', 'TikTok (optional)'],
] as const

export default function CardModal({
  me,
  onSaved,
  onClose,
}: {
  me: Player | null
  onSaved: (p: Player) => void
  onClose?: () => void
}) {
  const [name, setName] = useState(me?.name ?? '')
  const [h, setH] = useState({ ig: me?.ig ?? '', x: me?.x ?? '', sc: me?.sc ?? '', tt: me?.tt ?? '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const n = name.trim()
    const c = { ig: cleanHandle(h.ig), x: cleanHandle(h.x), sc: cleanHandle(h.sc), tt: cleanHandle(h.tt) }
    if (!n || n.length > 24) return setErr('Enter a display name (24 characters max).')
    if (!c.ig && !c.x && !c.sc) return setErr('Add at least one of Instagram, X or Snapchat.')
    for (const [k, label] of FIELDS) {
      if (c[k] && !HANDLE_RE.test(c[k])) {
        return setErr(`${label.replace(' (optional)', '')}: letters, numbers, dots and underscores only (30 max).`)
      }
    }
    setBusy(true)
    setErr('')
    const { data, error } = await getSupabase().rpc('save_card', {
      p_name: n,
      p_ig: c.ig || null,
      p_x: c.x || null,
      p_sc: c.sc || null,
      p_tt: c.tt || null,
    })
    setBusy(false)
    if (error || !data) return setErr('Could not save your card. Check the handles and try again.')
    onSaved(data as Player)
  }

  const input =
    'w-full rounded border border-line bg-paper px-3 py-2 text-sm text-ink outline-none focus:border-accent'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <form onSubmit={save} className="w-full max-w-sm rounded-lg border border-line bg-card p-5 shadow-xl">
        <h2 className="font-type text-xl">Juror card</h2>
        <p className="mt-1 text-sm text-muted">
          Everyone knows who you are. Your name and socials show next to everything you say.
        </p>
        <label className="mt-4 block text-xs font-semibold uppercase tracking-wide text-muted">
          Display name
          <input
            className={`${input} mt-1`}
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </label>
        <p className="mt-4 text-xs text-muted">At least one of Instagram, X or Snapchat:</p>
        {FIELDS.map(([k, label]) => (
          <label key={k} className="mt-2 block text-xs font-semibold uppercase tracking-wide text-muted">
            {label}
            <div className="mt-1 flex items-center gap-1">
              <span className="text-muted">@</span>
              <input
                className={input}
                value={h[k]}
                maxLength={31}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => setH({ ...h, [k]: e.target.value })}
              />
            </div>
          </label>
        ))}
        {err && <p className="mt-3 text-sm text-guilty">{err}</p>}
        <div className="mt-5 flex gap-2">
          <button
            type="submit"
            disabled={busy}
            className="flex-1 rounded bg-oxblood px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
          >
            {busy ? 'Saving...' : 'Save my card'}
          </button>
          {onClose && (
            <button type="button" onClick={onClose} className="rounded border border-line px-4 py-2 text-sm">
              Cancel
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
