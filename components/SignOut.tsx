import { signOut } from '@/app/actions/auth'

export function SignOut() {
  return (
    <form action={signOut}>
      <button className="link" type="submit">Sign out</button>
    </form>
  )
}
