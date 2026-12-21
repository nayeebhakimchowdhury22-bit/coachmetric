// Details the privacy notice and terms depend on. Anything in [square brackets] is a placeholder the founder's
// adviser fills in; while any remain, the pages show a "Draft for review" banner (see components/LegalPage.tsx).
export const CONTACT = 'info@coachmetric.com' // Set by the founder 21 Dec 2026
export const LEGAL = {
  entity: '[legal name of the business]',
  address: '[registered address]',
  ico: '[number]',
  updated: '[date of approval]',
}
export const isDraft = () => Object.values(LEGAL).some((v) => v.startsWith('['))
