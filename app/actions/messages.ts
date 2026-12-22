'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { uuid } from '@/lib/app/context'
import { messagesSince } from '@/lib/app/message-data'
import { MESSAGE_MAX, type Msg } from '@/lib/app/messages'
import { MESSAGE_WAIT_MS, sendEmailsSoon } from '@/lib/email/send-soon'

// CM16. The database decides who may write to which conversation and whether it is on; these actions
// only check the shape of what is sent and turn errors into plain words.
type R = { ok: true } | { ok: false; error: string }

const paths = (ws: string) => { revalidatePath(`/coach/${ws}`, 'layout'); revalidatePath(`/c/${ws}`, 'layout') }

export async function sendMessage(ws: string, client: string, body: string): Promise<{ ok: true; msgs: Msg[] } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, client: uuid, body: z.string().trim().min(1).max(MESSAGE_MAX) }).safeParse({ ws, client, body })
  if (!p.success) return { ok: false, error: friendlyError('message_invalid') }
  const supabase = await userClient()
  const before = new Date(Date.now() - 1000).toISOString()
  const { error } = await supabase.rpc('send_message', { ws, client, p_body: p.data.body })
  if (error) return { ok: false, error: friendlyError(error.message) }
  sendEmailsSoon(MESSAGE_WAIT_MS)
  try { return { ok: true, msgs: await messagesSince(supabase, ws, client, before) } } catch { return { ok: true, msgs: [] } }
}

// Coach: "New message". Turns messages on for the client if they are off, then sends, so one tap starts a
// conversation. If the message can't be sent, a conversation this call turned on is turned off again.
export async function startConversation(ws: string, client: string, body: string): Promise<R> {
  const p = z.object({ ws: uuid, client: uuid, body: z.string().trim().min(1).max(MESSAGE_MAX) }).safeParse({ ws, client, body })
  if (!p.success) return { ok: false, error: friendlyError('message_invalid') }
  const supabase = await userClient()
  const t = await supabase.from('message_threads').select('enabled').eq('workspace_id', ws).eq('client_id', client).maybeSingle()
  if (t.error) return { ok: false, error: friendlyError(t.error.message) }
  const turnOn = !t.data?.enabled
  if (turnOn) {
    const { error } = await supabase.rpc('set_messaging', { ws, clients: [client], p_on: true })
    if (error) return { ok: false, error: error.message.includes('messaging_clients_invalid') ? 'That client can’t be messaged. They may have been archived.' : friendlyError(error.message) }
  }
  const { error } = await supabase.rpc('send_message', { ws, client, p_body: p.data.body })
  if (error) {
    if (turnOn) await supabase.rpc('set_messaging', { ws, clients: [client], p_on: false })
    return { ok: false, error: friendlyError(error.message) }
  }
  sendEmailsSoon(MESSAGE_WAIT_MS)
  paths(ws)
  return { ok: true }
}

// The open conversation asks for anything new every few seconds while it is on screen. New messages from
// the other side are marked read, since the reader is looking at them.
export async function refreshMessages(ws: string, client: string, since: string | null, coach: boolean): Promise<{ ok: true; msgs: Msg[]; enabled: boolean } | { ok: false }> {
  const p = z.object({ ws: uuid, client: uuid, since: z.iso.datetime({ offset: true }).nullable() }).safeParse({ ws, client, since })
  if (!p.success) return { ok: false }
  const supabase = await userClient()
  try {
    const [msgs, t] = await Promise.all([
      messagesSince(supabase, ws, client, since),
      supabase.from('message_threads').select('enabled').eq('workspace_id', ws).eq('client_id', client).maybeSingle(),
    ])
    if (msgs.some((m) => m.from_coach !== coach && (!since || m.created_at > since))) {
      await supabase.rpc('read_messages', { ws, client })
      paths(ws)
    }
    return { ok: true, msgs, enabled: !!t.data?.enabled }
  } catch { return { ok: false } }
}

// Coach: turn messages on or off for some clients. Returns how many changed.
export async function setMessaging(ws: string, clients: string[], on: boolean): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, clients: z.array(uuid).min(1).max(500), on: z.boolean() }).safeParse({ ws, clients, on })
  if (!p.success) return { ok: false, error: friendlyError('messaging_clients_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('set_messaging', { ws, clients: p.data.clients, p_on: on })
  if (error) return { ok: false, error: friendlyError(error.message) }
  paths(ws)
  return { ok: true, changed: Number(data ?? 0) }
}

export async function saveMessageSettings(ws: string, hours: string, replyHours: number | null): Promise<R> {
  const p = z.object({ ws: uuid, hours: z.string().trim().max(120), reply: z.number().int().min(1).max(168).nullable() }).safeParse({ ws, hours, reply: replyHours })
  if (!p.success) return { ok: false, error: friendlyError('message_settings_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('save_message_settings', { ws, p_hours: p.data.hours || null, p_reply_hours: p.data.reply })
  if (error) return { ok: false, error: friendlyError(error.message) }
  paths(ws)
  return { ok: true }
}
