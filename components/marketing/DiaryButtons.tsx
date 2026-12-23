import type { Diary } from '@/app/actions/demo'

export function DiaryButtons({ diary }: { diary: Diary }) {
  return (
    <ul className="dm-diary" aria-label="Add to your diary">
      <li><a className="mk-btn" href={diary.google} target="_blank" rel="noreferrer">Google Calendar</a></li>
      <li><a className="mk-btn" href={diary.outlook} target="_blank" rel="noreferrer">Outlook.com</a></li>
      <li><a className="mk-btn" href={diary.file}>Apple or other calendar</a></li>
    </ul>
  )
}
