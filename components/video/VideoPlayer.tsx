'use client'
import { useRef } from 'react'
import '@/app/video.css'

// Plays one reply video through /checkin-video, which checks who is asking every time and hands over a
// two-minute link. Browser-recorded WebM files carry no length, so the player is nudged to work it out
// (otherwise the timeline can't be dragged).
export function VideoPlayer({ ws, videoId, label, poster }: { ws: string; videoId: string; label: string; poster?: string }) {
  const fixed = useRef(false)
  return (
    <video className="vidplayer" controls playsInline preload="metadata" aria-label={label} poster={poster}
      src={`/checkin-video/${ws}/${videoId}`}
      controlsList="nodownload noremoteplayback" disablePictureInPicture={false}
      onLoadedMetadata={(e) => {
        const v = e.currentTarget
        if (!Number.isFinite(v.duration) && !fixed.current) {
          fixed.current = true
          const back = () => { v.removeEventListener('durationchange', back); v.currentTime = 0 }
          v.addEventListener('durationchange', back)
          v.currentTime = 1e7
        }
      }}>
      Your browser can&rsquo;t play this video.
    </video>
  )
}
