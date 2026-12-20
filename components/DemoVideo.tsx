'use client'
import { useRef, useState } from 'react'
import '@/app/demo-video.css'

// A video demonstration that loads only when the person presses play: nothing is fetched from YouTube before
// then, and it plays from YouTube's privacy-enhanced domain. The channel that made the video is always named.
export function DemoVideo({ video, channel, name, compact = false }: { video: string; channel: string; name: string; compact?: boolean }) {
  const [on, setOn] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video)}?autoplay=1&rel=0&playsinline=1&modestbranding=1`
  return (
    <figure className={`dvid${compact ? ' compact' : ''}`}>
      {on ? (
        <div className="dvid-frame">
          <iframe ref={frame} src={src} title={`${name}: video demonstration`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen referrerPolicy="strict-origin-when-cross-origin" loading="lazy" />
        </div>
      ) : (
        <button type="button" className="dvid-poster" onClick={() => setOn(true)} aria-label={`Play video demonstration of ${name}`}>
          <span className="dvid-play" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>
          </span>
          <span className="dvid-text"><strong>Play video demo</strong><span>{name}</span></span>
        </button>
      )}
      <figcaption className="dvid-cap">Video by {channel || 'its creator'} on YouTube.{on ? null : ' It loads only when you press play.'}</figcaption>
    </figure>
  )
}
