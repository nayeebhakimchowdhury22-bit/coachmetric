import { z } from 'zod'
import { emailSchema } from '../validation.ts'
import { BEST_TIMES, isZone, type BestTime } from './when.ts'

// The name goes into an email, so it must look like a name: no web addresses or symbols someone could use to send
// their own message to a stranger from our address.
const NAME = /^\p{L}[\p{L}\p{M}\p{N} .'’-]*$/u
export const demoNameSchema = z.string().trim().transform((s) => s.replace(/\s+/g, ' '))
  .pipe(z.string().min(1, 'Enter your name.').max(60, 'Use 60 characters or fewer.')
    .regex(NAME, 'Use letters, spaces, hyphens and apostrophes only.')
    .refine((s) => !/\p{L}{2,}\.\p{L}{2,}/u.test(s), 'Enter your name, not a web address.'))

export const demoSchema = z.object({
  name: demoNameSchema,
  email: emailSchema,
  best: z.enum(Object.keys(BEST_TIMES) as [BestTime, ...BestTime[]]),
  start: z.iso.datetime(),
  zone: z.string().min(1).max(64).refine(isZone),
})
export type DemoRequest = z.infer<typeof demoSchema>
