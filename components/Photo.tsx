import { PHOTO, type PhotoKey } from '@/lib/photos'

// A decorative photo from lib/photos.ts. `sizes` tells the browser how wide it shows, so phones fetch
// the 800 px file. Decorative by default (empty alt), because the text next to it carries the meaning.
export function Photo({ k, sizes = '100vw', className, priority = false, alt = '', position }: {
  k: PhotoKey; sizes?: string; className?: string; priority?: boolean; alt?: string; position?: string
}) {
  const p = PHOTO[k]
  const base = `/photos/${p.name}`
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={className ? `photo ${className}` : 'photo'} src={`${base}-1600.webp`} srcSet={`${base}-800.webp 800w, ${base}-1600.webp ${p.w}w`}
      sizes={sizes} width={p.w} height={p.h} alt={alt} aria-hidden={alt ? undefined : true}
      loading={priority ? 'eager' : 'lazy'} decoding="async" fetchPriority={priority ? 'high' : undefined}
      style={position ? { objectPosition: position } : undefined} />
  )
}
