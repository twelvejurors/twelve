'use client'

import { useCallback, useEffect, useState } from 'react'

type Overview = {
  jury_size: number
  cases: { id: string; title: string }[]
  answers: { case_id: string; verdict: string; explanation: string }[]
  stats: { case_id: string; juries: number; correct: number }[]
  players: { id: string; name: string; ig: string | null; x: string | null; sc: string | null; tt: string | null; record: number; best: number; played: number }[]
  messages: { id: number; room_id: string; player_id: string; text: string; created_at: string }[]
}

export default function Admin() {
  const [password, setPassword] = useState('')
  const [authed, setAuthed] = useState(false)
  const [data, setData] = useState<Overview | null>(null)
  const [err, setErr] = useState('')
  const [size, setSize] = useState(12)
  const [showAnswers, setShowAnswers] = useState(false)

  const call = useCallback(
    async (pw: string, body: Record<string, unknown>) => {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': pw.trim() },
        body: JSON.stringify(body),
      })
      const out = await res.json().catch(() => ({ error: 'Bad response.' }))
      if (!res.ok) throw new Error(out.error ?? 'Request failed.')
      return out
    },
    [],
  )

  const load = useCallback(
    async (pw: string) => {
      try {
        const out = (await call(pw, { action: 'overview' })) as Overview
        setData(out)
        setSize(out.jury_size)
        setAuthed(true)
        setErr('')
        sessionStorage.setItem('admin', pw)
      } catch (e) {
        setAuthed(false)
        sessionStorage.removeItem('admin')
        setErr((e as Error).message)
      }
    },
    [call],
  )

  useEffect(() => {
    const saved = sessionStorage.getItem('admin')
    if (saved) {
      setPassword(saved)
      load(saved)
    }
  }, [load])

  async function act(body: Record<string, unknown>) {
    try {
      await call(password, body)
      await load(password)
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  const box = 'rounded-lg border border-line bg-card p-4'
  const small = 'rounded border border-line px-2 py-1 text-xs hover:bg-paper'

  if (!authed || !data) {
    return (
      <main className="mx-auto max-w-sm p-6">
        <h1 className="font-type text-2xl">Admin</h1>
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            load(password)
          }}
        >
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            autoComplete="current-password"
            className="min-w-0 flex-1 rounded border border-line bg-card px-3 py-2 text-sm"
          />
          <button className="rounded bg-oxblood px-4 py-2 text-sm font-semibold text-white">Enter</button>
        </form>
        {err && <p className="mt-3 text-sm text-guilty">{err}</p>}
      </main>
    )
  }

  const stats = Object.fromEntries(data.stats.map((s) => [s.case_id, s]))
  const answers = Object.fromEntries(data.answers.map((a) => [a.case_id, a]))
  const names = Object.fromEntries(data.players.map((p) => [p.id, p.name]))

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="font-type text-2xl">Admin</h1>
        <div className="flex gap-2">
          <button className={small} onClick={() => load(password)}>
            Refresh
          </button>
          <button
            className={small}
            onClick={() => {
              sessionStorage.removeItem('admin')
              setAuthed(false)
              setData(null)
              setPassword('')
            }}
          >
            Log out
          </button>
        </div>
      </div>
      {err && <p className="text-sm text-guilty">{err}</p>}

      <section className={box}>
        <h2 className="font-semibold">Jury size</h2>
        <p className="text-xs text-muted">
          1 to 12. Applies to new rooms and to rooms still waiting for jurors. Currently {data.jury_size}.
        </p>
        <div className="mt-2 flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={12}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            className="w-20 rounded border border-line bg-paper px-2 py-1 text-sm"
          />
          <button
            className="rounded bg-oxblood px-3 py-1 text-sm font-semibold text-white"
            onClick={() => act({ action: 'set_size', size })}
          >
            Save
          </button>
        </div>
      </section>

      <section className={box}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Cases ({data.cases.length})</h2>
          <button className={small} onClick={() => setShowAnswers(!showAnswers)}>
            {showAnswers ? 'Hide answers' : 'View answers'}
          </button>
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-muted">
              <tr>
                <th className="py-1 pr-2">Case</th>
                <th className="py-1 pr-2">Juries</th>
                <th className="py-1 pr-2">Correct</th>
                {showAnswers && <th className="py-1">Answer</th>}
              </tr>
            </thead>
            <tbody>
              {data.cases.map((c) => {
                const s = stats[c.id]
                const a = answers[c.id]
                return (
                  <tr key={c.id} className="border-t border-line align-top">
                    <td className="py-1.5 pr-2">
                      {c.id} {c.title}
                    </td>
                    <td className="py-1.5 pr-2">{s?.juries ?? 0}</td>
                    <td className="py-1.5 pr-2">
                      {s?.juries ? `${Math.round((s.correct / s.juries) * 100)}%` : '-'}
                    </td>
                    {showAnswers && (
                      <td className="py-1.5">
                        {a ? (
                          <>
                            <span className="font-semibold">
                              {a.verdict === 'guilty' ? 'Guilty' : 'Not guilty'}
                            </span>
                            <span className="block text-xs text-muted">{a.explanation}</span>
                          </>
                        ) : (
                          <span className="text-guilty">No answer on file</span>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className={box}>
        <h2 className="font-semibold">Players ({data.players.length})</h2>
        <ul className="mt-2 divide-y divide-line text-sm">
          {data.players.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 break-words">
                <span className="font-semibold">{p.name}</span>{' '}
                <span className="text-xs text-muted">
                  {[p.ig && `ig:${p.ig}`, p.x && `x:${p.x}`, p.sc && `sc:${p.sc}`, p.tt && `tt:${p.tt}`]
                    .filter(Boolean)
                    .join(' ')}{' '}
                  · streak {p.record} · best {p.best} · played {p.played}
                </span>
              </span>
              <button
                className={`${small} shrink-0 text-guilty`}
                onClick={() => {
                  if (confirm(`Remove ${p.name}? Their seats and messages go too.`)) act({ action: 'remove_player', id: p.id })
                }}
              >
                Remove
              </button>
            </li>
          ))}
          {!data.players.length && <li className="py-2 text-muted">No players yet.</li>}
        </ul>
      </section>

      <section className={box}>
        <h2 className="font-semibold">Latest chat messages</h2>
        <ul className="mt-2 divide-y divide-line text-sm">
          {data.messages.map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-2 py-1.5">
              <span className="min-w-0 break-words">
                <span className="font-semibold">{names[m.player_id] ?? 'Juror'}</span>{' '}
                <span className="text-xs text-muted">{new Date(m.created_at).toLocaleString()}</span>
                <span className="block whitespace-pre-wrap">{m.text}</span>
              </span>
              <button className={`${small} shrink-0 text-guilty`} onClick={() => act({ action: 'delete_message', id: m.id })}>
                Delete
              </button>
            </li>
          ))}
          {!data.messages.length && <li className="py-2 text-muted">No messages yet.</li>}
        </ul>
      </section>
    </main>
  )
}
