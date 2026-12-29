import { z } from 'zod'

// What a form editor sends and what a filled-in form sends, checked before the database checks it again.
const formQuestion = z.object({
  key: z.string().regex(/^[a-z_]{2,32}$/).optional(),
  prompt: z.string().trim().min(1).max(140),
  kind: z.enum(['choice', 'multi', 'yesno', 'scale5', 'scale10', 'number', 'text']),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(60)).max(8).optional(),
  min: z.number().finite().optional(), max: z.number().finite().optional(), unit: z.string().trim().max(12).optional(),
})
export type FormQuestionInput = z.infer<typeof formQuestion>
export const formSchema = z.object({ ws: z.uuid(), name: z.string().trim().min(1).max(60), q: z.array(formQuestion).min(1).max(15) })
export function formProblem(e: z.ZodError): string {
  const path = e.issues[0]?.path ?? []
  return path[0] === 'name' ? 'form_name_invalid' : path.includes('options') ? 'form_options_invalid' : 'form_questions_invalid'
}

// An option's key, several, a number, or the client's own words.
export const answersSchema = z.record(z.string().regex(/^[a-z_]{2,32}$/),
  z.union([z.string().min(1).max(4000), z.array(z.string().regex(/^[a-z0-9_]{1,32}$/)).min(1).max(8), z.number().finite()]))
