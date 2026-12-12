'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getSupabase } from '@/lib/supabase'
import type { CaseData, Message, Player, Room, Seat, Vote } from '@/lib/types'
import CardModal from './CardModal'
import CaseFile, { type Tab } from './CaseFile'
import Socials from './Socials'

const TAGLINE =
  "Twelve jurors. One case. No clock: you deliberate until all twelve agree. Get it right and you're summoned again. Get it wrong and you're dismissed. Everyone knows who you are."

const clearJoinParam = () => {
  if (window.location.search) window.history.replaceState(null, '', window.location.pathname)
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0]?.toUpperCase() ?? '')
    .join('') || '?'

export default function Game() {
  const [uid, setUid] = useState<string | null>(null)
  const [me, setMe] = useState<Player | null>(null)
  const [ready, setReady] = useState(false)
  const [fatal, setFatal] = useState('')
  const [notice, setNotice] = useState('')
  const [caseIds, setCaseIds] = useState<string[]>([])
  const [jurySize, setJurySize] = useState(12)
  const [roomId, setRoomId] = useState<string | null>(null)
  const [room, setRoom] = useState<Room | null>(null)
  const [seats, setSeats] = useState<Seat[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [people, setPeople] = useState<Record<string, Player>>({})
  const [caseData, setCaseData] = useState<CaseData | null>(null)
  const [board, setBoard] = useState<Player[]>([])
  const [tab, setTab] = useState<Tab>('Victim')
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null)
  const [showCard, setShowCard] = useState(false)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [dark, setDark] = useState(false)
  const [invite, setInvite] = useState<Room | null>(null)
  const [inviteNote, setInviteNote] = useState('')
  const [waiting, setWaiting] = useState<{ n: number; size: number } | null>(null)
  const [copied, setCopied] = useState(false)
  const fileRef = useRef<HTMLDivElement>(null)

  // ------------------------------------------------------------ loading

  const loadBoard = useCallback(async () => {
    const { data } = await getSupabase()
      .from('players')
      .select('*')
      .order('record', { ascending: false })
      .order('best', { ascending: false })
      .order('played', { ascending: false })
      .limit(50)
    if (data) setBoard(data as Player[])
  }, [])

  const loadMe = useCallback(async (id: string) => {
    const { data } = await getSupabase().from('players').select('*').eq('id', id).maybeSingle()
    setMe((data as Player) ?? null)
    return (data as Player) ?? null
  }, [])

  const loadRoom = useCallback(async (id: string) => {
    const sb = getSupabase()
    const [r, s] = await Promise.all([
      sb.from('rooms').select('*').eq('id', id).maybeSingle(),
      sb.from('seats').select('*').eq('room_id', id).order('joined_at'),
    ])
    if (r.data) setRoom(r.data as Room)
    if (s.data) setSeats(s.data as Seat[])
  }, [])

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'))
    let dead = false
    ;(async () => {
      const sb = getSupabase()
      let user = (await sb.auth.getSession()).data.session?.user ?? null
      if (user) {
        // Make sure the stored session still belongs to a real account.
        const check = await sb.auth.getUser()
        if (check.error || !check.data.user) {
          await sb.auth.signOut({ scope: 'local' })
          user = null
        }
      }
      if (!user) {
        const { data, error } = await sb.auth.signInAnonymously()
        if (error || !data.user) {
          if (!dead) setFatal('Could not open an anonymous session. Try again in a moment.')
          return
        }
        user = data.user
      }
      if (dead) return
      setUid(user.id)
      const [p, ids, st, seat] = await Promise.all([
        loadMe(user.id),
        sb.from('cases').select('id').order('id'),
        sb.from('settings').select('jury_size').maybeSingle(),
        sb
          .from('seats')
          .select('room_id')
          .eq('player_id', user.id)
          .eq('left', false)
          .order('joined_at', { ascending: false })
          .limit(1),
      ])
      if (dead) return
      setCaseIds((ids.data ?? []).map((c) => c.id as string))
      if (st.data) setJurySize(st.data.jury_size)
      const current = seat.data?.[0]?.room_id ?? null
      if (current) setRoomId(current)

      // Invitation link: /?join=<room id>
      const joinId = new URLSearchParams(window.location.search).get('join')
      if (joinId && joinId !== current) {
        const r = /^[0-9a-f-]{36}$/i.test(joinId)
          ? await sb.from('rooms').select('*').eq('id', joinId).maybeSingle()
          : { data: null }
        const n = r.data
          ? (await sb.from('seats').select('player_id', { count: 'exact', head: true }).eq('room_id', joinId).eq('left', false)).count ?? 0
          : 0
        if (dead) return
        const own = ' Here is your own next case.'
        if (!r.data) setInviteNote('This invitation link is not valid.' + own)
        else if (r.data.status !== 'open') setInviteNote('The jury you were invited to has already started.' + own)
        else if (p?.seen.includes(r.data.case_id)) setInviteNote("You were invited to a case you've already heard." + own)
        else if (n >= r.data.size) setInviteNote('The jury you were invited to is full.' + own)
        else setInvite(r.data as Room)
        if (!r.data || r.data.status !== 'open') clearJoinParam()
      } else if (joinId) clearJoinParam()

      if (!p) setShowCard(true)
      setReady(true)
      loadBoard()
    })()
    const tick = setInterval(() => setNow(Date.now()), 20000)
    const boardTick = setInterval(loadBoard, 60000)
    return () => {
      dead = true
      clearInterval(tick)
      clearInterval(boardTick)
    }
  }, [loadMe, loadBoard])

  // The room: first load, live updates, and a slow poll as a safety net.
  useEffect(() => {
    if (!roomId) return
    const sb = getSupabase()
    let dead = false
    loadRoom(roomId)
    sb.from('messages')
      .select('*')
      .eq('room_id', roomId)
      .order('created_at')
      .limit(1000)
      .then(({ data }) => {
        if (!dead && data) setMessages(data as Message[])
      })
    const refresh = () => loadRoom(roomId)
    const ch = sb
      .channel(`room-${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, refresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'seats', filter: `room_id=eq.${roomId}` }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'seats', filter: `room_id=eq.${roomId}` }, refresh)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'seats' }, refresh)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` },
        (payload) => {
          const m = payload.new as Message
          setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]))
        },
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (payload) => {
        const id = (payload.old as { id?: number }).id
        if (id != null) setMessages((list) => list.filter((x) => x.id !== id))
      })
      .subscribe()
    const poll = setInterval(refresh, 15000)
    return () => {
      dead = true
      clearInterval(poll)
      sb.removeChannel(ch)
    }
  }, [roomId, loadRoom])

  // Which case is on screen: the room's case, or the next one this player hasn't heard.
  const nextCaseId = useMemo(() => {
    const seen = new Set(me?.seen ?? [])
    return caseIds.find((id) => !seen.has(id)) ?? null
  }, [caseIds, me])
  const caseId = roomId ? (room?.case_id ?? null) : (invite?.case_id ?? nextCaseId)

  // How many jurors are already waiting on the jury this player would join.
  useEffect(() => {
    if (roomId || !caseId || !ready) {
      setWaiting(null)
      return
    }
    const sb = getSupabase()
    let dead = false
    const load = async () => {
      const base = sb.from('rooms').select('id, size, status')
      const { data: rooms } = invite
        ? await base.eq('id', invite.id)
        : await base.eq('case_id', caseId).eq('status', 'open').order('created_at').limit(20)
      const list = (rooms ?? []) as { id: string; size: number; status: string }[]
      if (dead) return
      if (!list.length) return setWaiting(null)
      const { data: taken } = await sb
        .from('seats')
        .select('room_id')
        .in('room_id', list.map((r) => r.id))
        .eq('left', false)
      if (dead) return
      for (const r of list) {
        const n = (taken ?? []).filter((x) => x.room_id === r.id).length
        if (r.status === 'open' && n < r.size) return setWaiting({ n, size: r.size })
      }
      setWaiting(null)
    }
    load()
    const t = setInterval(load, 10000)
    return () => {
      dead = true
      clearInterval(t)
    }
  }, [roomId, caseId, ready, invite])

  useEffect(() => {
    if (!caseId) return
    let dead = false
    getSupabase()
      .from('cases')
      .select('data')
      .eq('id', caseId)
      .maybeSingle()
      .then(({ data }) => {
        if (!dead && data) setCaseData(data.data as CaseData)
      })
    return () => {
      dead = true
    }
  }, [caseId])

  // Names and socials for everyone in the box or the chat.
  useEffect(() => {
    const known = new Set(Object.keys(people))
    const missing = [...new Set([...seats.map((s) => s.player_id), ...messages.map((m) => m.player_id)])].filter(
      (id) => !known.has(id),
    )
    if (!missing.length) return
    getSupabase()
      .from('players')
      .select('*')
      .in('id', missing)
      .then(({ data }) => {
        if (data?.length) setPeople((p) => ({ ...p, ...Object.fromEntries((data as Player[]).map((x) => [x.id, x])) }))
      })
  }, [seats, messages, people])

  // When the case closes, the streak has changed.
  const status = room?.status
  useEffect(() => {
    if (status === 'done' && uid) {
      loadMe(uid)
      loadBoard()
    }
  }, [status, uid, loadMe, loadBoard])

  // ------------------------------------------------------------ actions

  const shown = seats.filter((s) => !s.left || room?.status === 'done')
  const mySeat = roomId ? (seats.find((s) => s.player_id === uid && !s.left) ?? null) : null

  async function sit() {
    if (!me) return setShowCard(true)
    setBusy(true)
    setNotice('')
    const sb = getSupabase()
    const { data, error } = invite ? await sb.rpc('join_room', { rid: invite.id }) : await sb.rpc('join_next_case')
    setBusy(false)
    if (invite) {
      setInvite(null)
      clearJoinParam()
      if (error) return setNotice(`${error.message} Take a seat again for your own next case.`)
    }
    if (error) return setNotice('Could not take a seat. Try again.')
    if (data) setRoomId(data as string)
  }

  async function shareInvite() {
    if (!roomId) return
    const url = `${window.location.origin}/?join=${roomId}`
    const free = Math.max(size - shown.length, 0)
    const text = `Join my jury on Twelve. ${free} seat${free === 1 ? '' : 's'} left.`
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Twelve', text, url })
      } catch {}
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt('Copy this invitation link:', url)
    }
  }

  async function updateSeat(patch: Partial<Pick<Seat, 'vote' | 'final' | 'left'>>) {
    if (!roomId || !uid) return false
    setBusy(true)
    setNotice('')
    const { error } = await getSupabase().from('seats').update(patch).eq('room_id', roomId).eq('player_id', uid)
    await loadRoom(roomId)
    setBusy(false)
    if (error) setNotice(error.message || 'That did not go through. Try again.')
    return !error
  }

  async function leave() {
    if (!(await updateSeat({ left: true }))) return
    setRoomId(null)
    setRoom(null)
    setSeats([])
    setMessages([])
    setTab('Victim')
    if (uid) loadMe(uid)
    window.scrollTo({ top: 0 })
  }

  function jumpToExhibit(id: string) {
    setTab('Exhibits')
    setFocus({ id, n: Date.now() })
    fileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function toggleTheme() {
    const next = !dark
    setDark(next)
    document.documentElement.classList.toggle('dark', next)
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light')
    } catch {}
  }

  // ------------------------------------------------------------- status

  const size = room?.size ?? jurySize
  const guilty = shown.filter((s) => s.vote === 'guilty').length
  const notGuilty = shown.filter((s) => s.vote === 'not_guilty').length
  const allFinal = shown.length > 0 && shown.every((s) => s.final)
  const split = room?.status === 'deliberating' && allFinal && guilty > 0 && notGuilty > 0

  let statusText =
    waiting && waiting.n > 0
      ? `${waiting.n} of ${waiting.size} jurors waiting. Take a seat to join them.`
      : 'Read the file, then take a seat.'
  if (room?.status === 'open') statusText = `Waiting for jurors ${shown.length}/${size}`
  else if (split) statusText = 'Everyone locked, but the jury is split. Someone has to unlock.'
  else if (room?.status === 'deliberating') {
    const min = room.started_at ? Math.max(0, Math.floor((now - new Date(room.started_at).getTime()) / 60000)) : 0
    statusText = `Deliberating for ${min} min. No time limit.`
  } else if (room?.status === 'done') statusText = 'This case is closed.'

  const finished = ready && !roomId && caseIds.length > 0 && !nextCaseId
  const btn = 'rounded px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-90'

  return (
    <div className="min-h-screen">
      <header className="bg-oxblood text-white">
        <div className="mx-auto flex max-w-6xl items-start justify-between gap-4 px-4 py-5">
          <div>
            <h1 className="font-type text-4xl tracking-wide">Twelve</h1>
            <p className="mt-2 max-w-3xl text-sm text-white/85">{TAGLINE}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <button
              onClick={toggleTheme}
              className="rounded border border-white/40 px-2 py-1 text-xs hover:bg-white/10"
              aria-label="Switch between light and dark mode"
            >
              {dark ? 'Light' : 'Dark'}
            </button>
            {me && (
              <button
                onClick={() => setShowCard(true)}
                className="rounded border border-white/40 px-2 py-1 text-xs hover:bg-white/10"
              >
                My card
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="sticky top-0 z-20 border-b border-line bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
          <span className="font-type">
            {caseData && caseId ? `Case ${caseId}: ${caseData.title}` : finished ? 'No case' : 'Loading the case...'}
          </span>
          <span className={`flex-1 ${split ? 'font-semibold text-guilty' : 'text-muted'}`}>{statusText}</span>
          <span className="font-semibold">Your streak: {me?.record ?? 0}</span>
        </div>
      </div>

      <main className="mx-auto max-w-6xl px-4 py-4">
        {fatal && <p className="mb-4 rounded border border-guilty p-3 text-sm text-guilty">{fatal}</p>}

        {invite && !roomId && (
          <div className="mb-4 rounded-lg border-2 border-accent bg-card p-4 text-sm">
            <p className="font-type text-lg">You&apos;ve been invited to a jury.</p>
            <p className="mt-1">
              Case {invite.case_id}
              {waiting ? `: ${waiting.n} of ${waiting.size} seats taken` : ''}. Read the file below, then take a seat to
              join them.
            </p>
            <button
              onClick={() => {
                setInvite(null)
                clearJoinParam()
              }}
              className="mt-2 text-xs text-muted underline"
            >
              No thanks, show my own next case
            </button>
          </div>
        )}
        {inviteNote && !invite && !roomId && (
          <p className="mb-4 rounded-lg border border-line bg-card p-3 text-sm">{inviteNote}</p>
        )}

        {finished ? (
          <div className="rounded-lg border border-line bg-card p-6 text-center">
            <h2 className="font-type text-2xl">You have heard every case.</h2>
            <p className="mt-2 text-sm text-muted">There is nothing left on the docket for you.</p>
          </div>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <div ref={fileRef} className="min-w-0 scroll-mt-14">
              {caseData ? (
                <CaseFile c={caseData} tab={tab} setTab={setTab} focus={focus} />
              ) : (
                <div className="rounded-lg border border-line bg-card p-6 text-sm text-muted">Opening the file...</div>
              )}
            </div>

            <div className="min-w-0 space-y-4">
              <section className="rounded-lg border border-line bg-card p-4">
                <h2 className="font-type text-lg">Jury box</h2>
                <div className="mt-3 grid grid-cols-6 gap-2">
                  {Array.from({ length: Math.max(size, shown.length) }, (_, i) => {
                    const s = shown[i]
                    const p = s ? people[s.player_id] : null
                    const ring =
                      s?.vote === 'guilty'
                        ? 'border-guilty'
                        : s?.vote === 'not_guilty'
                          ? 'border-notguilty'
                          : s
                            ? 'border-muted'
                            : 'border-dashed border-line'
                    const label = s
                      ? `${p?.name ?? 'Juror'}: ${
                          s.vote === 'guilty' ? 'leaning Guilty' : s.vote === 'not_guilty' ? 'leaning Not guilty' : 'undecided'
                        }${s.final ? ', locked' : ''}`
                      : 'Empty seat'
                    return (
                      <div key={i} className="relative mx-auto" title={label} aria-label={label}>
                        <div
                          className={`flex h-11 w-11 items-center justify-center rounded-full border-4 text-xs font-bold ${ring} ${
                            s?.player_id === uid ? 'bg-accent/15' : ''
                          }`}
                        >
                          {s ? (p ? initials(p.name) : '') : ''}
                        </div>
                        {s?.final && (
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 border border-card ${
                              s.vote === 'guilty' ? 'bg-guilty' : 'bg-notguilty'
                            }`}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>

                <div className="mt-4 flex h-2 overflow-hidden rounded bg-line">
                  <div className="bg-guilty" style={{ width: `${(guilty / Math.max(size, 1)) * 100}%` }} />
                  <div className="flex-1" />
                  <div className="bg-notguilty" style={{ width: `${(notGuilty / Math.max(size, 1)) * 100}%` }} />
                </div>
                <div className="mt-1 flex justify-between text-xs">
                  <span className="font-semibold text-guilty">Guilty {guilty}</span>
                  <span className="text-muted">Undecided {Math.max(size - guilty - notGuilty, 0)}</span>
                  <span className="font-semibold text-notguilty">Not guilty {notGuilty}</span>
                </div>

                <div className="mt-4 space-y-2">
                  {!mySeat && (
                    <button
                      onClick={sit}
                      disabled={busy || !ready}
                      className={`${btn} w-full bg-oxblood text-white`}
                    >
                      Take a seat
                    </button>
                  )}

                  {mySeat && room?.status !== 'done' && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => updateSeat({ vote: 'guilty' as Vote })}
                          disabled={busy || mySeat.final}
                          className={`${btn} border-2 border-guilty ${
                            mySeat.vote === 'guilty' ? 'bg-guilty text-white' : 'text-guilty'
                          }`}
                        >
                          Guilty
                        </button>
                        <button
                          onClick={() => updateSeat({ vote: 'not_guilty' as Vote })}
                          disabled={busy || mySeat.final}
                          className={`${btn} border-2 border-notguilty ${
                            mySeat.vote === 'not_guilty' ? 'bg-notguilty text-white' : 'text-notguilty'
                          }`}
                        >
                          Not guilty
                        </button>
                      </div>
                      {room?.status === 'deliberating' &&
                        (mySeat.final ? (
                          <button
                            onClick={() => updateSeat({ final: false })}
                            disabled={busy}
                            className={`${btn} w-full border border-line`}
                          >
                            Unlock to change my vote
                          </button>
                        ) : (
                          <button
                            onClick={() => updateSeat({ final: true })}
                            disabled={busy || !mySeat.vote}
                            className={`${btn} w-full bg-ink text-paper`}
                          >
                            Lock my final verdict
                          </button>
                        ))}
                      {room?.status === 'open' && (
                        <button onClick={leave} disabled={busy} className="w-full text-xs text-muted underline">
                          Leave the box
                        </button>
                      )}
                    </>
                  )}

                  {mySeat && room?.status === 'done' && (
                    <div className="rounded border border-line bg-paper p-4 text-center">
                      <p className="font-type text-lg">
                        {room.correct
                          ? "Case closed. You've been summoned again."
                          : "You've been dismissed from jury duty."}
                      </p>
                      <p className="mt-1 text-sm text-muted">Your streak: {me?.record ?? 0}</p>
                      <button onClick={leave} disabled={busy} className={`${btn} mt-3 w-full bg-oxblood text-white`}>
                        Go to my next case
                      </button>
                    </div>
                  )}

                  {mySeat && room?.status === 'open' && (
                    <div className="rounded border border-dashed border-accent p-3 text-sm">
                      <p className="font-semibold">
                        {shown.length} of {size} jurors seated. {Math.max(size - shown.length, 0)} more needed.
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        Bring people in: anyone who opens your link sits on this jury.
                      </p>
                      <button onClick={shareInvite} className={`${btn} mt-2 w-full border-2 border-accent text-accent`}>
                        {copied ? 'Link copied' : 'Invite people to this jury'}
                      </button>
                    </div>
                  )}

                  {notice && <p className="text-sm text-guilty">{notice}</p>}
                </div>
              </section>

              <Chat
                messages={messages}
                people={people}
                canType={!!mySeat}
                seated={!!roomId}
                onExhibit={jumpToExhibit}
                onSend={async (text) => {
                  if (!roomId || !uid) return false
                  const { error } = await getSupabase()
                    .from('messages')
                    .insert({ room_id: roomId, player_id: uid, text })
                  return !error
                }}
              />
            </div>
          </div>
        )}

        <section className="mt-4 rounded-lg border border-line bg-card p-4">
          <h2 className="font-type text-lg">Leaderboard</h2>
          <p className="text-xs text-muted">First to a streak of 50 wins.</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-1 pr-2">#</th>
                  <th className="py-1 pr-2">Juror</th>
                  <th className="py-1 pr-2 text-right">Streak</th>
                  <th className="py-1 pr-2 text-right">Best</th>
                  <th className="py-1 text-right">Played</th>
                </tr>
              </thead>
              <tbody>
                {board.map((p, i) => (
                  <tr key={p.id} className={`border-t border-line ${p.id === uid ? 'bg-accent/10' : ''}`}>
                    <td className="py-1.5 pr-2 text-muted">{i + 1}</td>
                    <td className="py-1.5 pr-2">
                      <span className="mr-2 font-semibold">{p.name}</span>
                      <Socials p={p} />
                      {p.record >= 50 && <span className="ml-2 text-xs font-bold text-accent">WINNER</span>}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-semibold">{p.record}</td>
                    <td className="py-1.5 pr-2 text-right">{p.best}</td>
                    <td className="py-1.5 text-right">{p.played}</td>
                  </tr>
                ))}
                {!board.length && (
                  <tr>
                    <td colSpan={5} className="py-3 text-center text-muted">
                      No jurors yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {showCard && uid && (
        <CardModal
          me={me}
          onClose={me ? () => setShowCard(false) : undefined}
          onSaved={(p) => {
            setMe(p)
            setPeople((all) => ({ ...all, [p.id]: p }))
            setShowCard(false)
            loadBoard()
          }}
        />
      )}
    </div>
  )
}

// E1 to E8 in a message become buttons. Everything else is plain text.
function MessageText({ text, onExhibit }: { text: string; onExhibit: (id: string) => void }) {
  const parts = text.split(/\b(E[1-8])\b/g)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <button
            key={i}
            onClick={() => onExhibit(part)}
            className="mx-0.5 rounded bg-oxblood px-1.5 font-type text-xs text-white hover:opacity-80"
          >
            {part}
          </button>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  )
}

function Chat({
  messages,
  people,
  canType,
  seated,
  onSend,
  onExhibit,
}: {
  messages: Message[]
  people: Record<string, Player>
  canType: boolean
  seated: boolean
  onSend: (text: string) => Promise<boolean>
  onExhibit: (id: string) => void
}) {
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = box.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const t = text.trim()
    if (!t || sending) return
    setSending(true)
    setErr('')
    const ok = await onSend(t.slice(0, 500))
    setSending(false)
    if (ok) setText('')
    else setErr('Message not sent. Try again.')
  }

  return (
    <section className="rounded-lg border border-line bg-card">
      <h2 className="border-b border-line px-4 py-3 font-type text-lg">Jury chat</h2>
      <div ref={box} className="h-80 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        {!messages.length && (
          <p className="text-muted">{seated ? 'No one has spoken yet.' : 'Take a seat to join the deliberation.'}</p>
        )}
        {messages.map((m) => {
          const p = people[m.player_id]
          return (
            <div key={m.id}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold">{p?.name ?? 'Juror'}</span>
                {p && <Socials p={p} />}
                <span className="text-[10px] text-muted">
                  {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <p className="whitespace-pre-wrap break-words">
                <MessageText text={m.text} onExhibit={onExhibit} />
              </p>
            </div>
          )
        })}
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-line p-3">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          disabled={!canType}
          placeholder={canType ? 'Say something. Type E3 to point at an exhibit.' : 'Only seated jurors can speak.'}
          className="min-w-0 flex-1 rounded border border-line bg-paper px-3 py-2 text-sm outline-none focus:border-accent disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!canType || sending || !text.trim()}
          className="rounded bg-oxblood px-4 py-2 text-sm font-semibold text-white"
        >
          Send
        </button>
      </form>
      {err && <p className="px-3 pb-3 text-sm text-guilty">{err}</p>}
    </section>
  )
}
