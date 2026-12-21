// Why AI wording was not used, in words a coach understands. The figures are the same either way.
const WHY: Record<string, string> = {
  timeout: 'the AI service took too long', rate_limited: 'the AI service is busy', provider_error: 'the AI service returned an error',
  refused: 'the AI service declined', over_cap: 'today’s AI limit for this workspace is reached', malformed: 'its reply was not in the expected form',
  unsupported_number: 'it used a figure that is not in your records', unknown_fact: 'it cited something that is not in your records',
  unsafe: 'it included advice the rules do not allow', too_long: 'it was too long',
}
export const fallbackText = (reason: string | null | undefined) => (reason ? `AI wording not used: ${WHY[reason] ?? 'it could not be checked'}.` : null)
