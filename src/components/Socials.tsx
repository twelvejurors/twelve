import type { Player } from '@/lib/types'

const NETWORKS = [
  ['ig', 'IG', 'Instagram', (h: string) => `https://instagram.com/${h}`],
  ['x', 'X', 'X', (h: string) => `https://x.com/${h}`],
  ['sc', 'SC', 'Snapchat', (h: string) => `https://snapchat.com/add/${h}`],
  ['tt', 'TT', 'TikTok', (h: string) => `https://tiktok.com/@${h}`],
] as const

export default function Socials({ p }: { p: Pick<Player, 'ig' | 'x' | 'sc' | 'tt'> }) {
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {NETWORKS.map(([key, label, full, url]) => {
        const h = p[key]
        if (!h) return null
        return (
          <a
            key={key}
            href={url(encodeURIComponent(h))}
            target="_blank"
            rel="noopener noreferrer nofollow"
            title={`${full}: @${h}`}
            className="rounded border border-line px-1 text-[10px] font-semibold leading-4 text-accent hover:bg-accent hover:text-card"
          >
            {label}
          </a>
        )
      })}
    </span>
  )
}
