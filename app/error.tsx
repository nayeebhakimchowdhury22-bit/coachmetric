'use client'

// Shown when a page fails to load. Never shows technical details.
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main>
      <h1>Something went wrong</h1>
      <p>We couldn't load this page. Check your connection and try again.</p>
      <button className="btn" type="button" onClick={() => reset()}>Try again</button>
    </main>
  )
}
