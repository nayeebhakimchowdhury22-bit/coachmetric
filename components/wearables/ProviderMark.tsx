import { PROVIDER, isProvider } from '@/lib/wearables/catalogue'

// A provider's monogram on its colour. No third-party logo files are bundled (their brand rules apply).
export function ProviderMark({ provider, size }: { provider: string; size?: 'sm' | 'lg' }) {
  if (!isProvider(provider)) return <span className={`pmark manual${size ? ` ${size}` : ''}`} aria-hidden="true">✎</span>
  const p = PROVIDER[provider]
  return <span className={`pmark${size ? ` ${size}` : ''}`} style={{ ['--pc' as string]: p.colour }} aria-hidden="true" title={p.label}>{p.mark}</span>
}
