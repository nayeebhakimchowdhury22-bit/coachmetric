// Plain data, shared by server pages and client components.
export const ROW_OUTCOME: Record<string, string> = {
  ok: 'Will be added',
  name_missing: 'No name',
  name_too_long: 'Name longer than 80 characters',
  email_invalid: 'Email address not valid',
  duplicate_in_file: 'Same email appears earlier in the file',
  already_client: 'Already a client',
  already_invited: 'Already has an open invitation',
  already_planned: 'Already on your planned list',
  over_capacity: 'No free place on your plan',
}
export const FILE_ERROR: Record<string, string> = {
  too_large: 'Files can be up to 100 KB.',
  not_utf8: "We couldn't read this file. Save it as CSV UTF-8 and try again.",
  binary: "This doesn't look like a CSV file. Save it as CSV UTF-8 and try again.",
  no_header: 'The first row must be the headings name and email.',
  columns: 'Only two columns are allowed: name and email. Remove any other columns and try again.',
  too_many_rows: 'Files can have up to 200 people. Split the list and import it in parts.',
  empty: 'There is nobody in this file.',
  unclosed_quote: 'A quotation mark in the file is never closed. Check the file and try again.',
}
