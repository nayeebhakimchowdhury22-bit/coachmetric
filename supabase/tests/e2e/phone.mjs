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
  await setRow(p, n).locator('.aw-tick').click()
}
export const finishWorkout = async (p) => {
  await p.locator('#aw-list').click()
  await p.locator('dialog[open]').getByRole('button', { name: 'Finish workout' }).click()
  await p.locator('dialog[open]').getByRole('button', { name: 'Save workout' }).click()
}
