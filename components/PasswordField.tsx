'use client'
import { useState } from 'react'

// A password box with a Show button, so people can check what they typed instead of typing it twice.
export function PasswordField({ id, label, value, onChange, autoComplete, describedBy }: {
  id: string; label: string; value: string; onChange: (v: string) => void
  autoComplete: 'current-password' | 'new-password'; describedBy: string
}) {
  const [shown, setShown] = useState(false)
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <div className="pwfield">
        <input id={id} name="password" type={shown ? 'text' : 'password'} autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false}
          required value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={describedBy} />
        <button type="button" aria-pressed={shown} aria-label="Show password" onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
      </div>
    </>
  )
}
