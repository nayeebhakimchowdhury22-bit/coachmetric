import Link from 'next/link'

export default function NotFound() {
  return (
    <main>
      <h1>Not found</h1>
      <p>This page doesn't exist, or you don't have access to it.</p>
      <Link className="btn" href="/home">Go to your home page</Link>
    </main>
  )
}
