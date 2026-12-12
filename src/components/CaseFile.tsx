'use client'

import { useEffect } from 'react'
import type { CaseData } from '@/lib/types'

export const TABS = ['Victim', 'Timeline', 'Scene', 'People', 'Exhibits', 'Theories & rules'] as const
export type Tab = (typeof TABS)[number]

const RULES = [
  'The jury debates in the chat. There is no time limit.',
  'Lean Guilty or Not guilty at any time. Your seat shows your leaning to everyone.',
  'When you are sure, lock your final verdict. You can unlock to change your vote.',
  'The case closes only when every juror has locked the same verdict.',
  'The correct answer is never shown. Get it right and your streak grows by one. Get it wrong and it goes back to zero.',
  'You hear each case once, in order. First to a streak of 50 wins.',
  'Type E1 to E8 in the chat to point at an exhibit.',
]

export default function CaseFile({
  c,
  tab,
  setTab,
  focus,
}: {
  c: CaseData
  tab: Tab
  setTab: (t: Tab) => void
  focus: { id: string; n: number } | null
}) {
  useEffect(() => {
    if (!focus || tab !== 'Exhibits') return
    document.getElementById(`exhibit-${focus.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [focus, tab])

  const exhibits = (side: 'p' | 'd') => (
    <div>
      <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
        {side === 'p' ? 'Prosecution' : 'Defence'}
      </h4>
      <ul className="space-y-2">
        {c.exhibits
          .filter((e) => e[1] === side)
          .map(([id, , text]) => (
            <li
              key={id}
              id={`exhibit-${id}`}
              className={`rounded border p-2 text-sm transition-colors ${
                focus?.id === id ? 'border-accent bg-accent/10' : 'border-line'
              }`}
            >
              <span className="mr-2 rounded bg-oxblood px-1.5 py-0.5 font-type text-xs text-white">{id}</span>
              {text}
            </li>
          ))}
      </ul>
    </div>
  )

  return (
    <section className="rounded-lg border border-line bg-card">
      <div className="border-b border-line p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-accent">{c.charge}</p>
        <p className="mt-1 text-sm">{c.summary}</p>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-line px-2 pt-2" role="tablist">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`whitespace-nowrap rounded-t px-3 py-2 text-sm ${
              tab === t ? 'bg-oxblood font-semibold text-white' : 'text-muted hover:text-ink'
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="p-4 text-sm leading-relaxed">
        {tab === 'Victim' && <p className="whitespace-pre-line">{c.victim}</p>}
        {tab === 'Timeline' && (
          <ol className="space-y-2">
            {c.timeline.map(([when, what], i) => (
              <li key={i} className="grid grid-cols-[7.5rem_1fr] gap-3 border-b border-line pb-2 last:border-0">
                <span className="font-type text-xs text-accent">{when}</span>
                <span>{what}</span>
              </li>
            ))}
          </ol>
        )}
        {tab === 'Scene' && <p className="whitespace-pre-line">{c.scene}</p>}
        {tab === 'People' && (
          <ul className="space-y-3">
            {c.persons.map(([name, role, note], i) => (
              <li key={i} className="border-b border-line pb-3 last:border-0">
                <p className="font-semibold">{name}</p>
                <p className="text-xs text-muted">{role}</p>
                <p className="mt-1">{note}</p>
              </li>
            ))}
          </ul>
        )}
        {tab === 'Exhibits' && (
          <div className="grid gap-4 sm:grid-cols-2">
            {exhibits('p')}
            {exhibits('d')}
          </div>
        )}
        {tab === 'Theories & rules' && (
          <div className="space-y-4">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-guilty">The prosecution says</h4>
              <p className="mt-1 whitespace-pre-line">{c.prosecution}</p>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-notguilty">The defence says</h4>
              <p className="mt-1 whitespace-pre-line">{c.defence}</p>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-muted">Rules</h4>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {RULES.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
