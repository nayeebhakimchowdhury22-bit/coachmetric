// Plain data, shared by server pages and client components.
export const KIND: Record<string, string> = {
  access: 'A copy of their data', erasure: 'Delete their data', rectification: 'Correct something',
  restriction: 'Pause use of their data', objection: 'Object to how data is used',
}
// The same requests as the client sees them.
export const MY_KIND: Record<string, string> = {
  access: 'A copy of my data', erasure: 'Delete my data', rectification: 'Correct something',
  restriction: 'Pause use of my data', objection: 'Object to how my data is used',
}
export const STATUS: Record<string, string> = {
  open: 'Received', in_progress: 'Being handled', completed: 'Done', refused: 'Declined', withdrawn: 'Withdrawn',
}
