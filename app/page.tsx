import Link from 'next/link'

export default function Landing() {
  return (
    <main>
      <h1>CoachMetric</h1>
      <p>Check-ins, training and progress for online coaches and their clients.</p>
      <p>Access is by invitation only during the pilot.</p>
      <Link className="btn" href="/sign-in">Sign in</Link>
    </main>
  )
}
