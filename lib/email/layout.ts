// One look for every email CoachMetric sends (20 Dec 2026): a warm paper background, the CoachMetric logo at
// the top and CoachMetric's name at the foot (Nayeeb, 22 Dec: every email is CoachMetric branded), a brand-tinted headline panel, a short body, an optional "what happens next" list, one full-width button,
// a small note and a quiet footer. No invisible filler characters: spam filters (Outlook's above all) distrust them. Tables and inline styles only, so it holds up in Gmail, Outlook and Apple Mail.
// Light by default; email apps that support it get a dark version from the <style> block.
// Every piece of variable text is escaped here; callers pass plain text.

import { esc } from './resend.ts'
import { LEGAL } from '../legal.ts'
import { brandTheme, DEFAULT_BRAND, mix, readable } from '../app/brand.ts'

export type EmailStep = { title: string; text: string }
export type EmailLook = {
  origin?: string           // where the CoachMetric logo is loaded from (https in sent emails); a same-site path without it
  from?: string             // the coach's business, shown in the headline panel of an email sent for them (invitations)
  brand?: string | null     // hex; CoachMetric green when missing
  logo?: string | null      // address of the coach's logo (https in sent emails); never used for generic emails
  preheader: string         // the preview line inbox lists show
  kicker: string            // big words in the headline panel, e.g. "You're invited."
  title: string
  intro: string
  facts?: [string, string][] // label and value rows, before the steps
  steps?: EmailStep[]
  stepsTitle?: string
  button: { label: string; href: string }
  note?: string             // small line under the button
  footer: string[]          // lines in the footer
  stop?: string             // unsubscribe page for this kind of email (optional emails only)
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const C = { page: '#f7f6f2', card: '#fffffe', ink: '#191814', mut: '#5f5c57', faint: '#6b6863', line: '#e3e0da', ring: '#8a8781' }
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'C'
export const EMAIL_LINE = 'CoachMetric · check-ins and training for coaches and their clients'
// Who is really writing: helps people, and spam filters, tell our emails from fakes.
export const SENDER_LINE = `Sent by ${LEGAL.entity}, trading as CoachMetric. Company number ${LEGAL.company}. ${LEGAL.address}.`

export const STOP_LABEL = 'Unsubscribe from these emails'

export function emailColours(brand?: string | null) {
  const t = brandTheme(brand ?? DEFAULT_BRAND)
  const button = t.light.button, onButton = t.light.onButton
  // A soft tint for the headline panel, and a headline colour that reads on it.
  const tint = mix(button, '#ffffff', 0.9)
  const kicker = readable(button, [tint], '#000000', 4.5).color
  const darkBtn = t.dark.button, darkOn = t.dark.onButton
  return { button, onButton, tint, kicker, darkBtn, darkOn, darkTint: mix(darkBtn, '#141311', 0.82) }
}

export function renderEmail(l: EmailLook): string {
  const c = emailColours(l.brand)
  // https in sent emails; a same-site path for the Settings preview; plain http only on this machine.
  const logo = l.logo && /^(https:\/\/|\/(?!\/)|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(l.logo) ? l.logo : null
  // The coach's own logo, or their initials and name, inside the panel.
  const mark = !l.from ? '' : logo
    ? `<img src="${esc(logo)}" alt="${esc(l.from ?? '')}" height="32" style="display:block;height:32px;width:auto;max-width:160px;border:0;font-weight:700;font-size:15px;color:${C.ink};">`
    : `<div class="e-btn" style="width:30px;height:30px;line-height:30px;border-radius:8px;background-color:${c.button};color:${c.onButton};font-size:12px;font-weight:700;text-align:center;font-family:${FONT};">${esc(initials(l.from ?? ''))}</div>`
  const steps = l.steps?.length ? `
<p class="e-fg" style="margin:26px 0 0 0;font-size:16px;font-weight:650;letter-spacing:-0.2px;color:${C.ink};">${esc(l.stepsTitle ?? 'What happens next')}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 0 0;">
${l.steps.map((s, i) => {
    const last = i === l.steps!.length - 1
    const border = last ? '' : `border-bottom:1px solid ${C.line};`
    return `<tr><td width="38" class="e-line" style="width:38px;padding:14px 0;${border}vertical-align:top;"><div class="e-step" style="width:24px;height:24px;line-height:24px;border:1px solid ${C.ring};border-radius:12px;background-color:${C.card};color:${C.mut};font-size:12px;font-weight:600;text-align:center;">${i + 1}</div></td>
<td class="e-line" style="padding:14px 0;${border}vertical-align:top;"><p class="e-fg" style="margin:0;font-size:14.5px;font-weight:600;line-height:1.4;color:${C.ink};">${esc(s.title)}</p><p class="e-muted" style="margin:2px 0 0 0;font-size:13.5px;line-height:1.5;color:${C.mut};">${esc(s.text)}</p></td></tr>`
  }).join('\n')}
</table>` : ''

  const facts = l.facts?.length ? `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 0 0;">
${l.facts.map(([k, v]) => `<tr><td class="e-muted e-line" style="padding:10px 14px 10px 0;border-bottom:1px solid ${C.line};font-size:13.5px;line-height:1.5;color:${C.mut};vertical-align:top;white-space:nowrap;">${esc(k)}</td>
<td class="e-fg e-line" style="padding:10px 0;border-bottom:1px solid ${C.line};font-size:14.5px;font-weight:600;line-height:1.45;color:${C.ink};vertical-align:top;word-break:break-word;">${esc(v)}</td></tr>`).join('\n')}
</table>` : ''

  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${esc(l.title)}</title>
<style>
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
@media (max-width:520px){.e-pad{padding-left:20px!important;padding-right:20px!important}.e-kick{font-size:34px!important}}
@media (prefers-color-scheme:dark){
.e-bg{background-color:#0d0c0b!important}.e-fg{color:#f2f0ec!important}.e-muted{color:#a7a49f!important}.e-faint{color:#8a8782!important}
.e-line{border-color:#2a2825!important}.e-step{background-color:#161513!important;border-color:#6b6863!important;color:#a7a49f!important}
.e-btn{background-color:${c.darkBtn}!important;color:${c.darkOn}!important}.e-panel{background-color:${c.darkTint}!important}.e-kick{color:#f2f0ec!important}}
[data-ogsc] .e-bg{background-color:#0d0c0b!important}[data-ogsc] .e-fg{color:#f2f0ec!important}[data-ogsc] .e-muted{color:#a7a49f!important}
[data-ogsc] .e-faint{color:#8a8782!important}[data-ogsc] .e-line{border-color:#2a2825!important}[data-ogsc] .e-btn{background-color:${c.darkBtn}!important;color:${c.darkOn}!important}
[data-ogsc] .e-panel{background-color:${c.darkTint}!important}[data-ogsc] .e-kick{color:#f2f0ec!important}
</style></head>
<body style="margin:0;padding:0;background-color:${C.page};" class="e-bg">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${C.page};">${esc(l.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="e-bg" bgcolor="${C.page}" style="background-color:${C.page};font-family:${FONT};">
<tr><td align="center" style="padding:0 0 24px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;">
<tr><td class="e-pad" style="padding:26px 32px 14px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle;"><img src="${esc((l.origin ?? '').replace(/\/+$/, ''))}/icons/icon-192.png" alt="" width="32" height="32" style="display:block;width:32px;height:32px;border:0;border-radius:9px;"></td>
<td class="e-fg" style="padding:0 0 0 10px;font-size:18px;font-weight:700;letter-spacing:-0.3px;color:${C.ink};vertical-align:middle;">CoachMetric</td>
</tr></table></td></tr>
<tr><td class="e-pad" style="padding:0 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td class="e-panel" bgcolor="${c.tint}" style="background-color:${c.tint};border-radius:18px;padding:40px 30px 36px 30px;">
${l.from ? `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="vertical-align:middle;">${mark}</td>
${logo ? '' : `<td class="e-fg" style="padding:0 0 0 10px;font-size:15px;font-weight:650;color:${C.ink};vertical-align:middle;">${esc(l.from)}</td>`}
</tr></table>` : `<div style="width:44px;height:6px;border-radius:3px;background-color:${c.button};font-size:0;line-height:0;" class="e-btn">&nbsp;</div>`}
<p class="e-kick" style="margin:18px 0 0 0;font-size:44px;font-weight:800;letter-spacing:-1.5px;line-height:1.02;color:${c.kicker};">${esc(l.kicker)}</p>
</td></tr></table></td></tr>
<tr><td class="e-pad e-fg" style="padding:26px 32px 34px 32px;font-size:15px;line-height:1.55;color:${C.ink};text-align:left;">
<h1 class="e-fg" style="margin:0;font-size:25px;font-weight:700;letter-spacing:-0.5px;line-height:1.22;color:${C.ink};">${esc(l.title)}</h1>
<p class="e-muted" style="margin:8px 0 0 0;font-size:16px;line-height:1.55;color:${C.mut};">${esc(l.intro)}</p>
${facts}${steps}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 0 0;"><tr>
<td align="center" class="e-btn" bgcolor="${c.button}" style="background-color:${c.button};border-radius:10px;">
<a href="${esc(l.button.href)}" target="_blank" class="e-btn" style="display:block;padding:14px 20px;font-size:15.5px;font-weight:650;line-height:20px;color:${c.onButton};background-color:${c.button};text-decoration:none;text-align:center;border-radius:10px;">${esc(l.button.label)}</a>
</td></tr></table>
${l.note ? `<p class="e-muted" style="margin:12px 0 0 0;font-size:13px;line-height:1.5;color:${C.mut};">${esc(l.note)}</p>` : ''}
</td></tr>
<tr><td class="e-pad e-faint e-line" style="padding:20px 32px 30px 32px;border-top:1px solid ${C.line};font-size:12px;line-height:1.65;color:${C.faint};text-align:center;">
${l.stop ? `<a href="${esc(l.stop)}" target="_blank" class="e-faint" style="color:${C.faint};text-decoration:underline;">${STOP_LABEL}</a><br>` : ''}${[...l.footer, EMAIL_LINE, SENDER_LINE].map(esc).join('<br>')}
</td></tr>
</table></td></tr></table>
</body></html>`
}
