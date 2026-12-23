import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daySlots, dayOffer, openSlots } from './slots.ts'
import { UK, dateIn, dayIn, timeIn, whenLine } from './when.ts'
import { diaryToken, googleLink, guestEvent, icsFile, readDiaryToken } from './calendar.ts'
import { demoNameSchema, demoSchema } from './request.ts'

const KEY = 'k'.repeat(40), uk = (d: Date | string) => timeIn(new Date(d), UK)

test('hours: weekdays 10am to 8pm, Saturday 12pm to 6pm, no Sunday, winter and summer', () => {
  for (const d of ['2027-01-04', '2027-01-08', '2027-07-05']) {
    const s = daySlots(d)
    assert.deepEqual([s.length, uk(s[0]), uk(s.at(-1)!)], [40, '10:00am', '7:45pm'], d)
    assert.ok(s.every((x) => dateIn(x, UK) === d))
  }
  for (const d of ['2027-01-09', '2027-07-10']) { const s = daySlots(d); assert.deepEqual([s.length, uk(s[0]), uk(s.at(-1)!)], [24, '12:00pm', '5:45pm'], d) }
  assert.equal(daySlots('2027-01-10').length, 0)
  for (const d of ['2026-12-25', '2026-12-26', '2027-01-01']) assert.equal(daySlots(d).length, 0, d)
  assert.equal(daySlots('2027-01-04')[0].toISOString(), '2027-01-04T10:00:00.000Z')
  assert.equal(daySlots('2027-07-05')[0].toISOString(), '2027-07-05T09:00:00.000Z')
})
test('each day offers 40% of its times: the same on every visit, different from day to day', () => {
  const a = dayOffer('2027-01-04', KEY)
  assert.equal(a.length, 16)
  assert.equal(dayOffer('2027-01-09', KEY).length, 10) // 40% of 24 is 9.6
  assert.deepEqual(dayOffer('2027-01-04', KEY), a)
  assert.notDeepEqual(dayOffer('2027-01-05', KEY).map(uk), a.map(uk))
  assert.notDeepEqual(dayOffer('2027-01-04', 'z'.repeat(40)), a)
  // Over many days every time of day comes up, and none far more than the rest.
  const n = new Map<string, number>()
  let days = 0
  for (let i = 0; i < 700; i++) { const d = new Date(Date.UTC(2027, 1, 1 + i)); if (d.getUTCDay() % 6 === 0) continue; const o = dayOffer(d.toISOString().slice(0, 10), KEY); if (o.length) days++; for (const s of o) n.set(uk(s), (n.get(uk(s)) ?? 0) + 1) }
  assert.equal(n.size, 40)
  for (const [t, c] of n) assert.ok(c / days > 0.28 && c / days < 0.52, `${t} ${c / days}`)
})
test('open times leave out what is booked, without a replacement, and anything within two hours', () => {
  const now = new Date('2027-01-04T07:00:00Z'), all = openSlots(now, KEY, [])
  const monday = all.filter((s) => s.startsWith('2027-01-04'))
  assert.equal(monday.length, 16)
  assert.deepEqual(openSlots(now, KEY, [monday[3].replace('.000Z', '+00:00')]), all.filter((s) => s !== monday[3]))
  assert.ok(openSlots(new Date('2027-01-04T13:05:00Z'), KEY, []).every((s) => s >= '2027-01-04T15:05'))
  assert.ok(all.at(-1)! < '2027-02-01')
  assert.ok(openSlots(new Date('2027-01-04T23:30:00Z'), KEY, [])[0] >= '2027-01-05')
})
test('times read clearly at home and abroad', () => {
  const at = new Date('2026-12-28T10:15:00Z')
  assert.equal(whenLine(at, UK), 'Monday 28 December at 10:15am UK time')
  assert.equal(whenLine(at, 'Africa/Accra'), 'Monday 28 December at 10:15am UK time')
  assert.equal(whenLine(at, 'Asia/Dubai'), 'Monday 28 December at 10:15am UK time (2:15pm Dubai time)')
  assert.equal(whenLine(new Date('2026-12-28T19:45:00Z'), 'Australia/Sydney'), 'Monday 28 December at 7:45pm UK time (Tuesday 29 December, 6:45am Sydney time)')
  assert.equal(dayIn(new Date('2027-07-05T23:30:00Z'), UK), 'Tuesday 6 July')
  assert.equal(timeIn(new Date('2027-01-04T00:00:00Z'), UK), '12:00am')
})
test('calendar file: right moment, escaped text, folded lines', () => {
  const ics = icsFile({ start: new Date('2027-07-05T09:00:00Z'), title: 'Demo; one, two', details: 'Line one\n' + 'é'.repeat(80), where: 'https://meet.example.com/x' })
  assert.match(ics, /DTSTART:20270705T090000Z\r\nDTEND:20270705T091500Z\r\n/)
  assert.match(ics, /SUMMARY:Demo\\; one\\, two\r\n/)
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75))
  assert.ok(ics.replace(/\r\n /g, '').includes('DESCRIPTION:Line one\\n' + 'é'.repeat(80)))
  assert.equal(new URL(googleLink(guestEvent(new Date('2027-07-05T09:00:00Z')))).searchParams.get('dates'), '20270705T090000Z/20270705T091500Z')
})
test('diary links are signed', () => {
  const at = new Date('2027-01-04T10:15:00Z'), t = diaryToken(at, KEY)
  assert.deepEqual(readDiaryToken(t, KEY), at)
  assert.equal(readDiaryToken(t.replace(/^\d+/, (n) => String(+n + 15)), KEY), null)
  assert.equal(readDiaryToken(t, 'z'.repeat(40)), null)
  for (const x of ['', null, 'a.b', t + 'x']) assert.equal(readDiaryToken(x, KEY), null)
})
test('names must look like names, so the form can’t carry a message to a stranger', () => {
  for (const n of ['Jo', 'J. R. Smith', "Siân O'Neill-Khan", '  Ana   María ', '山田 太郎', 'আয়েশা']) assert.ok(demoNameSchema.safeParse(n).success, n)
  for (const n of ['', '   ', 'Win at evil.com', 'http://x', 'a@b', '<b>Hi</b>', 'x'.repeat(61), 'A\nB: c/d']) assert.ok(!demoNameSchema.safeParse(n).success, n)
  const good = { name: 'Jo', email: 'JO@Example.com', best: 'any', start: '2027-01-04T10:15:00.000Z', zone: UK }
  assert.equal(demoSchema.parse(good).email, 'jo@example.com')
  assert.ok(!demoSchema.safeParse({ ...good, zone: 'Not/AZone' }).success)
  assert.ok(!demoSchema.safeParse({ ...good, best: 'toString' }).success)
})
