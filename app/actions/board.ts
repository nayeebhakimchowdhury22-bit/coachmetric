'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'

// CM17 noticeboard. The database checks ownership, the audience and every field again.
const uuid = z.uuid()
const local = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
type R = { ok: true; id?: string } | { ok: false; error: string; id?: string }

const itemSchema = z.object({
  kind: z.enum(['post', 'guide', 'event', 'poll']),
  title: z.string().trim().min(1).max(120),
  body: z.string().max(4000),
  link: z.string().trim().max(500),
  starts: local.or(z.literal('')),
  ends: local.or(z.literal('')),
  tz: z.string().max(64),
  place: z.string().trim().max(120),
  audience: z.enum(['everyone', 'selected']),
  recipients: z.array(uuid).max(500),
  options: z.array(z.string().trim().max(80)).max(6),
  pinned: z.boolean(),
})
export type BoardInput = z.infer<typeof itemSchema>

function refresh(ws: string, id?: string) {
  revalidatePath(`/coach/${ws}/board`)
  if (id) revalidatePath(`/coach/${ws}/board/${id}`)
  revalidatePath(`/c/${ws}`, 'layout')
}

// Saves the item; with publish, also publishes it. A failed publish leaves the saved draft in place.
export async function saveBoardItem(ws: string, id: string | null, input: BoardInput, publish = false): Promise<R> {
  const p = z.object({ ws: uuid, id: uuid.nullable(), i: itemSchema, publish: z.boolean() }).safeParse({ ws, id, i: input, publish })
  if (!p.success) {
    const f = p.error.issues[0]?.path[1]
    return { ok: false, error: friendlyError(f === 'title' ? 'board_title_invalid' : f === 'body' ? 'board_body_too_long' : f === 'link' ? 'board_link_invalid'
      : f === 'starts' ? 'board_event_time_missing' : f === 'options' ? 'board_poll_options_invalid' : f === 'recipients' ? 'board_recipients_invalid' : 'board_fields_invalid') }
  }
  const i = p.data.i
  const event = i.kind === 'event'
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('save_board_item', {
    ws: p.data.ws, item: p.data.id, kind: i.kind, title: i.title, body: i.body.replace(/\r\n/g, '\n'), link_url: i.kind === 'poll' ? null : i.link || null,
    starts_local: event && i.starts ? i.starts : null, ends_local: event && i.ends ? i.ends : null, time_zone: event ? i.tz || null : null,
    place: event ? i.place || null : null, audience: i.audience, recipients: i.audience === 'selected' ? i.recipients : null,
    options: i.kind === 'poll' ? i.options.filter((o) => o.trim()) : null, pinned: i.pinned,
  })
  if (error) return { ok: false, error: friendlyError(error.message) }
  const saved = data as string
  if (publish) {
    const r = await supabase.rpc('set_board_status', { ws: p.data.ws, item: saved, action: 'publish' })
    if (r.error) { refresh(p.data.ws, saved); return { ok: false, error: friendlyError(r.error.message), id: saved } }
  }
  refresh(p.data.ws, saved)
  return { ok: true, id: saved }
}

export async function setBoardStatus(ws: string, id: string, action: 'publish' | 'archive' | 'restore' | 'delete'): Promise<R> {
  const p = z.object({ ws: uuid, id: uuid, a: z.enum(['publish', 'archive', 'restore', 'delete']) }).safeParse({ ws, id, a: action })
  if (!p.success) return { ok: false, error: friendlyError('board_not_found') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_board_status', { ws: p.data.ws, item: p.data.id, action: p.data.a })
  if (error) return { ok: false, error: friendlyError(error.message) }
  refresh(p.data.ws, p.data.a === 'delete' ? undefined : p.data.id)
  return { ok: true }
}

// Client answers. Answering again changes the answer; it never adds a second one.
export async function voteOnPoll(ws: string, item: string, option: string): Promise<R> {
  const p = z.object({ ws: uuid, item: uuid, o: uuid }).safeParse({ ws, item, o: option })
  if (!p.success) return { ok: false, error: friendlyError('board_option_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('board_vote', { ws: p.data.ws, item: p.data.item, choice: p.data.o })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}/board`, 'layout')
  return { ok: true }
}

export async function answerEvent(ws: string, item: string, response: 'going' | 'not_going'): Promise<R> {
  const p = z.object({ ws: uuid, item: uuid, r: z.enum(['going', 'not_going']) }).safeParse({ ws, item, r: response })
  if (!p.success) return { ok: false, error: friendlyError('board_fields_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('board_rsvp', { ws: p.data.ws, item: p.data.item, response: p.data.r })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}/board`, 'layout')
  return { ok: true }
}
