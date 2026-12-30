// Shared steps for the client portal's phone layout (below 768px): the Daily log is a list of rows that open an
// editor, the weekly check-in opens from its lead card, and a workout has its own screen. TEST ONLY.
export const openRow = async (p, key) => {
  await p.locator(`#dl-${key}`).click()
  const other = p.getByRole('button', { name: 'Enter a different value' })
  if (await other.isVisible()) await other.click()
  await p.locator('dialog.csheet[open]').waitFor()
}
// Types a value for one measurement and saves it. Leaves the editor open when `stay` is set (an expected failure).
export const logRow = async (p, key, value, stay = false) => {
  await openRow(p, key)
  const radio = p.locator(`dialog[open] input[name="m-${key}"][value="${value}"]`)
  if (await radio.count()) await radio.check({ force: true }); else await p.fill(`#m-${key}`, String(value))
  await p.locator('dialog[open]').getByRole('button', { name: /^(Save|Try again)$/ }).click()
  if (!stay) await p.locator('dialog.csheet[open]').waitFor({ state: 'detached' })
}
export const rowText = async (p, key) => (await p.locator(`#dl-${key}`).innerText()).replace(/\s+/g, ' ').trim()
export const startCheckin = async (p) => { const b = p.getByRole('button', { name: 'Start check-in' }); if (await b.isVisible()) await b.click() }
// The set row of the exercise on screen: `n` counts from 1.
export const setRow = (p, n) => p.locator('.aw-row:not(.aw-hd)').nth(n - 1)
export const logSet = async (p, n, { kg, reps }) => {
  if (kg !== undefined) await setRow(p, n).locator('input').first().fill(String(kg))
  await setRow(p, n).locator('input').last().fill(String(reps))
  await tickSet(p, n)
}
// The set being done now is logged from the button at the foot of the screen; the others have their own tick.
export const tickSet = async (p, n) => { const t = setRow(p, n).locator('.aw-tick'); if (await t.count()) await t.click(); else await p.locator('.aw-log').click() }
// Below 1100px the reply opens from a button; does nothing when it is already on screen.
export const openReply = async (p) => { const b = p.getByRole('button', { name: /^(Write|Continue) reply$/ }); await p.locator('form.composer').waitFor({ state: 'attached' }); if (await b.isVisible()) await b.click() }
// Opens one optional part of the coach's reply (Saved replies, Weekly actions, Video message, Steps target).
export const openPart = async (p, name) => { await openReply(p); const b = p.locator('.composer .extra h3 button', { hasText: name }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click() }
export const finishWorkout = async (p) => {
  await p.locator('#aw-list').click()
  await p.locator('dialog[open]').getByRole('button', { name: 'Finish workout' }).click()
  await p.locator('dialog[open]').getByRole('button', { name: 'Save workout' }).click()
}
