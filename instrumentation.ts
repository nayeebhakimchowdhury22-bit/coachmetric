// Runs once when the server starts. Bad configuration stops startup here.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { env } = await import('./lib/env')
    env()
  }
}
