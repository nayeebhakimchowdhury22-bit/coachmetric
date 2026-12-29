// Help guide text, shared by the coach and client help pages. Written for CoachMetric; it only
// describes features that exist.
import type { Step } from '@/components/Guide'

export const installSteps = (home: string): Step[] => [
  { title: 'Open CoachMetric in your phone\'s browser', body: 'Use Safari on an iPhone or iPad, or Chrome on Android. Sign in as usual.' },
  { title: 'iPhone or iPad: Add to Home Screen', body: 'Tap the Share button (the square with an arrow), scroll down and tap "Add to Home Screen", then "Add".' },
  { title: 'Android: Install app', body: 'Tap the menu (three dots, top right) and choose "Install app" or "Add to Home screen". If you see an "Install CoachMetric" button on this page, you can use that instead.' },
  { title: 'Open it from your home screen', body: 'CoachMetric opens full screen like an app. It still needs an internet connection, and you stay signed in the same way as in the browser.', href: home, link: 'Go to Today' },
]

type CoachGuide = { id: string; title: string; intro: string; steps: Step[]; install?: boolean }
// Without nutrition, its guide goes too.
export const coachGuides = (ws: string, nutrition = true): CoachGuide[] => allCoachGuides(ws).filter((g) => nutrition || g.id !== 'nutrition')
const allCoachGuides = (ws: string): CoachGuide[] => [
  {
    id: 'setup', title: 'Set up your workspace', intro: 'From an empty workspace to a client with a plan, in five steps.',
    steps: [
      { title: 'Invite a client', body: 'Enter their email address. They get a one-time link to join, confirm they are 18 or over and read the privacy notice. Treat the link like a password.', href: `/coach/${ws}/invite`, link: 'Open Invite clients' },
      { title: 'Check the forms', body: 'New clients answer the intake form once, then a weekly check-in. Both start from CoachMetric\'s built-in versions; change them under Forms and publish when ready.', href: `/coach/${ws}/forms`, link: 'Open Forms' },
      { title: 'Build a programme', body: 'Start from a ready-made template under Programmes, Templates, or add your own sessions and exercises. A programme can repeat the same week or change week by week. Published versions never change, so clients keep the plan they were given.', href: `/coach/${ws}/programmes`, link: 'Open Programmes' },
      { title: 'Assign it and plan their week', body: 'On the client\'s page, assign the programme. A template puts every session on their calendar from the start date; for other programmes, use Weekly plan to choose which session falls on which day and time. The plan shows on your calendar and on their Train page.', href: `/coach/${ws}/clients`, link: 'Open Clients' },
      { title: 'Add a Foundation habit', body: 'Habits are small daily behaviours your client ticks off on Today. Start with one Foundation habit; Growth and Mastery open once Foundation habits reach 75% over 30 days.', href: `/coach/${ws}/habits`, link: 'Open Habits' },
    ],
  },
  {
    id: 'search', title: 'Find anything fast', intro: 'Get to a client in a couple of keystrokes.',
    steps: [
      { title: 'Use Find a client', body: 'On a computer, the search box sits at the top of the sidebar. Press Ctrl+K (Cmd+K on a Mac) to jump straight to it from any page.' },
      { title: 'Type part of a name', body: 'Press Enter. The Clients list shows everyone whose name matches, and keeps your search when you come back to it.', href: `/coach/${ws}/clients`, link: 'Open Clients' },
      { title: 'On a phone', body: 'Tap Clients in the bottom bar and use the search box at the top of the list. Pages that don\'t fit in the bottom bar, like Calendar and Habits, are in the menu behind your initials.' },
    ],
  },
  {
    id: 'review', title: 'Review a check-in', intro: 'The weekly loop: their week comes in, your reply goes out once.',
    steps: [
      { title: 'Open Check-ins', body: 'Waiting check-ins are listed oldest first, with skip requests for you to approve or decline.', href: `/coach/${ws}/checkins`, link: 'Open Check-ins' },
      { title: 'Read what changed', body: 'Each review starts with "What changed": weight against their phase, answers that moved since the week before, and training that week. Tap an item to jump to the detail.' },
      { title: 'Write your reply', body: 'Pick feedback from your saved replies and up to five actions with due dates. Your draft saves itself after a moment, so you can leave and come back to it.' },
      { title: 'Send to client', body: 'Press "Send to client". It goes once, even if you press it twice or the connection drops. Your client sees your feedback and their dated actions on Today.' },
    ],
  },
  {
    id: 'forms', title: 'Make and send your own form', intro: 'Ask anything, whenever you need it, and keep the answers with the client.',
    steps: [
      { title: 'Open Forms and choose New form', body: 'It sits beside Weekly check-in and New client intake. Give the form a name.', href: `/coach/${ws}/forms?form=new`, link: 'Start a new form' },
      { title: 'Add your questions', body: 'Up to 15: free text, choices, yes or no, scales and numbers. The preview shows what your client sees.' },
      { title: 'Publish, then send it', body: 'Pick one client, a few, or select all. They get an alert and an email, and the form shows on their Today page.' },
      { title: 'Read the answers', body: 'You get an alert when someone answers. Answers are on the form\'s page and on the client\'s Check-ins tab.' },
      { title: 'Give new clients your documents', body: 'Under New client intake, press Upload attachment. Each new client is emailed the documents when they send their starting answers.', href: `/coach/${ws}/forms?form=intake`, link: 'Open New client intake' },
    ],
  },
  {
    id: 'nutrition', title: 'Plan a client\'s meals', intro: 'Set their meals once, then see each week whether they stuck to them.',
    steps: [
      { title: 'Open Nutrition Planning', body: 'Choose a client. Each has two lists: training days and non-training days.', href: `/coach/${ws}/nutrition`, link: 'Open Nutrition Planning' },
      { title: 'Add their meals', body: 'Meal 1, Meal 2 and so on, each with protein, carbs and fat. Calories fill in for you, or type your own. Copy one kind of day to the other and adjust it.' },
      { title: 'They answer every day', body: 'Your client sees the meals in their daily log and says Yes or No to sticking to each one, with a comment if they want.' },
      { title: 'Read it in their check-in', body: 'The weekly review shows how many days they said Yes, and each day\'s comment.', href: `/coach/${ws}/checkins`, link: 'Open Check-ins' },
      { title: 'Track calories and macros', body: 'A client can log meals here or upload their MyFitnessPal export on their Nutrition page; you can upload it for them on their profile. Their Nutrition tab charts it against your targets.', href: `/coach/${ws}/clients`, link: 'Open Clients' },
      { title: 'Don\'t use nutrition?', body: 'Switch it off at the top of Nutrition Planning or in Settings. It disappears from every client\'s portal and nothing is deleted.', href: `/coach/${ws}/settings`, link: 'Open Settings' },
    ],
  },
  { id: 'install', title: 'Install the app on your phone', intro: 'Add CoachMetric to your home screen so it opens like an app.', steps: installSteps(`/coach/${ws}`), install: true },
]
