// Providers, measurement types and the provider capability matrix. Mirrors the reference rows in
// migration 0032 (wearable_providers, wearable_metric_types); a unit test keeps the two in step.
//
// Only measurements a provider actually supplies through its authorised API are listed. The app never
// shows a measurement for a provider that does not appear here, and never fills a gap with an estimate.

export type ProviderKey = 'whoop' | 'oura' | 'garmin' | 'google_health' | 'apple_health' | 'health_connect'
export type Category = 'activity' | 'recovery' | 'sleep' | 'training' | 'body'
export type MetricKey =
  | 'steps' | 'active_energy' | 'total_energy' | 'walking_distance' | 'active_minutes' | 'exercise_minutes'
  | 'recovery_score' | 'readiness_score' | 'hrv_rmssd' | 'hrv_sdnn' | 'resting_hr' | 'respiratory_rate'
  | 'sleep_total' | 'sleep_efficiency' | 'sleep_rem' | 'sleep_deep' | 'sleep_light' | 'sleep_awake' | 'sleep_consistency' | 'sleep_nap'
  | 'workout_duration' | 'workout_avg_hr' | 'workout_max_hr' | 'workout_energy' | 'training_strain' | 'day_strain'
  | 'weight' | 'body_fat' | 'lean_mass'

export type MetricType = {
  key: MetricKey; label: string; short: string; category: Category; unit: string; shape: 'daily' | 'session'
  proprietary: boolean; comparable: boolean; min: number; max: number; dp: number
  checkin?: { metric: 'steps' | 'sleep_hours' | 'weight'; factor: number }
}

const m = (key: MetricKey, label: string, short: string, category: Category, unit: string, shape: 'daily' | 'session', min: number, max: number, dp: number,
  extra: Partial<MetricType> = {}): MetricType => ({ key, label, short, category, unit, shape, proprietary: false, comparable: true, min, max, dp, ...extra })

export const METRICS: MetricType[] = [
  m('steps', 'Daily steps', 'Steps', 'activity', 'steps', 'daily', 0, 150000, 0, { checkin: { metric: 'steps', factor: 1 } }),
  m('active_energy', 'Active calories', 'Active kcal', 'activity', 'kcal', 'daily', 0, 10000, 0),
  m('total_energy', 'Total calories burned', 'Total kcal', 'activity', 'kcal', 'daily', 0, 15000, 0),
  m('walking_distance', 'Walking distance', 'Distance', 'activity', 'm', 'daily', 0, 200000, 0),
  m('active_minutes', 'Active minutes', 'Active min', 'activity', 'min', 'daily', 0, 1440, 0),
  m('exercise_minutes', 'Exercise duration', 'Exercise', 'activity', 'min', 'daily', 0, 1440, 0),
  m('recovery_score', 'Recovery score', 'Recovery', 'recovery', '%', 'daily', 0, 100, 0, { proprietary: true, comparable: false }),
  m('readiness_score', 'Training readiness', 'Readiness', 'recovery', 'score', 'daily', 0, 100, 0, { proprietary: true, comparable: false }),
  m('hrv_rmssd', 'Heart rate variability (RMSSD)', 'HRV', 'recovery', 'ms', 'daily', 1, 300, 0, { comparable: false }),
  m('hrv_sdnn', 'Heart rate variability (SDNN)', 'HRV (SDNN)', 'recovery', 'ms', 'daily', 1, 300, 0, { comparable: false }),
  m('resting_hr', 'Resting heart rate', 'Resting HR', 'recovery', 'bpm', 'daily', 25, 150, 0),
  m('respiratory_rate', 'Respiratory rate', 'Resp. rate', 'recovery', 'breaths/min', 'daily', 4, 40, 1),
  m('sleep_total', 'Total sleep', 'Sleep', 'sleep', 'min', 'session', 0, 1440, 0, { checkin: { metric: 'sleep_hours', factor: 1 / 60 } }),
  m('sleep_efficiency', 'Sleep efficiency', 'Efficiency', 'sleep', '%', 'session', 0, 100, 0),
  m('sleep_rem', 'REM sleep', 'REM', 'sleep', 'min', 'session', 0, 1440, 0),
  m('sleep_deep', 'Deep sleep', 'Deep', 'sleep', 'min', 'session', 0, 1440, 0),
  m('sleep_light', 'Light sleep', 'Light', 'sleep', 'min', 'session', 0, 1440, 0),
  m('sleep_awake', 'Awake time', 'Awake', 'sleep', 'min', 'session', 0, 1440, 0),
  m('sleep_consistency', 'Sleep consistency', 'Consistency', 'sleep', '%', 'session', 0, 100, 0, { proprietary: true, comparable: false }),
  m('sleep_nap', 'Naps', 'Naps', 'sleep', 'min', 'session', 0, 600, 0),
  m('workout_duration', 'Workout duration', 'Workouts', 'training', 'min', 'session', 0, 1440, 0),
  m('workout_avg_hr', 'Average heart rate', 'Avg HR', 'training', 'bpm', 'session', 25, 250, 0),
  m('workout_max_hr', 'Maximum heart rate', 'Max HR', 'training', 'bpm', 'session', 25, 250, 0),
  m('workout_energy', 'Workout energy', 'Workout kcal', 'training', 'kcal', 'session', 0, 10000, 0),
  m('training_strain', 'Workout strain', 'Strain', 'training', 'score', 'session', 0, 21, 1, { proprietary: true, comparable: false }),
  m('day_strain', 'Day strain', 'Day strain', 'training', 'score', 'daily', 0, 21, 1, { proprietary: true, comparable: false }),
  m('weight', 'Weight', 'Weight', 'body', 'kg', 'daily', 30, 300, 1, { checkin: { metric: 'weight', factor: 1 } }),
  m('body_fat', 'Body fat', 'Body fat', 'body', '%', 'daily', 2, 75, 1),
  m('lean_mass', 'Lean body mass', 'Lean mass', 'body', 'kg', 'daily', 10, 200, 1),
]
export const METRIC: Record<MetricKey, MetricType> = Object.fromEntries(METRICS.map((x) => [x.key, x])) as Record<MetricKey, MetricType>
export const CATEGORY_LABEL: Record<Category, string> = { activity: 'Activity', recovery: 'Recovery', sleep: 'Sleep', training: 'Training', body: 'Body composition' }

// How a client gets the provider's data into CoachMetric.
//   web_oauth   - sign in with the provider on the web; the server syncs
//   ios_app     - Apple Health lives only on the iPhone; the CoachMetric iOS app reads it (HealthKit)
//   android_app - Health Connect lives only on the Android phone; the CoachMetric Android app reads it
export type Delivery = 'web_oauth' | 'ios_app' | 'android_app'

// What has to happen before real clients can connect, independent of this code.
//   built            - integration written end to end; needs only the developer credentials in the environment
//   approval_needed  - code structure in place; the provider must approve the app (and production access)
//   native_app       - needs the CoachMetric phone app, which is not published yet
export type Readiness = 'built' | 'approval_needed' | 'native_app'

export type ProviderInfo = {
  key: ProviderKey; label: string; maker: string; delivery: Delivery; readiness: Readiness
  device: string; colour: string; mark: string // two-letter monogram on a coloured tile (no third-party logos bundled)
  metrics: MetricKey[]
  note: string // shown on the card for anything not yet connectable
  troubleshooting: string[]
}

export const PROVIDERS: ProviderInfo[] = [
  {
    key: 'whoop', label: 'WHOOP', maker: 'WHOOP', delivery: 'web_oauth', readiness: 'built', device: 'WHOOP strap', colour: '#111111', mark: 'W',
    metrics: ['recovery_score', 'hrv_rmssd', 'resting_hr', 'respiratory_rate', 'sleep_total', 'sleep_efficiency', 'sleep_rem', 'sleep_deep',
      'sleep_light', 'sleep_awake', 'sleep_consistency', 'sleep_nap', 'workout_duration', 'workout_avg_hr', 'workout_max_hr', 'workout_energy',
      'training_strain', 'day_strain', 'total_energy', 'weight'],
    note: '',
    troubleshooting: [
      'Open the WHOOP app and let it sync with your strap. New sleep and recovery appear here once WHOOP has scored them.',
      'If it says “Reconnection required”, WHOOP ended access. Tap Reconnect and sign in to WHOOP again.',
      'WHOOP does not share step counts through its API, so steps stay a manual entry unless another device provides them.',
    ],
  },
  {
    key: 'oura', label: 'Oura Ring', maker: 'Oura', delivery: 'web_oauth', readiness: 'approval_needed', device: 'Oura Ring', colour: '#2f3a4a', mark: 'O',
    metrics: ['steps', 'active_energy', 'total_energy', 'walking_distance', 'active_minutes', 'readiness_score', 'hrv_rmssd', 'resting_hr',
      'respiratory_rate', 'sleep_total', 'sleep_efficiency', 'sleep_rem', 'sleep_deep', 'sleep_light', 'sleep_awake', 'workout_duration', 'workout_energy'],
    note: 'Coming soon. CoachMetric is registering with Oura’s API programme.',
    troubleshooting: ['Open the Oura app so the ring syncs.', 'Oura shares data only while your Oura membership is active.'],
  },
  {
    key: 'garmin', label: 'Garmin Connect', maker: 'Garmin', delivery: 'web_oauth', readiness: 'approval_needed', device: 'Garmin watch', colour: '#0a6ebd', mark: 'G',
    metrics: ['steps', 'active_energy', 'total_energy', 'walking_distance', 'active_minutes', 'exercise_minutes', 'hrv_rmssd', 'resting_hr',
      'respiratory_rate', 'sleep_total', 'sleep_rem', 'sleep_deep', 'sleep_light', 'sleep_awake', 'workout_duration', 'workout_avg_hr',
      'workout_max_hr', 'workout_energy', 'weight', 'body_fat'],
    note: 'Coming soon. Garmin must approve CoachMetric for its Connect Developer Program first.',
    troubleshooting: ['Sync your watch in the Garmin Connect app.'],
  },
  {
    key: 'google_health', label: 'Fitbit', maker: 'Google Health', delivery: 'web_oauth', readiness: 'approval_needed', device: 'Fitbit or Pixel Watch', colour: '#00a3a1', mark: 'F',
    metrics: ['steps', 'total_energy', 'walking_distance', 'active_minutes', 'exercise_minutes', 'hrv_rmssd', 'resting_hr', 'respiratory_rate',
      'sleep_total', 'sleep_rem', 'sleep_deep', 'sleep_light', 'sleep_awake', 'workout_duration', 'workout_avg_hr', 'workout_max_hr', 'workout_energy',
      'weight', 'body_fat'],
    note: 'Coming soon. Uses the Google Health API (the Fitbit Web API was retired); Google must verify CoachMetric’s access first.',
    troubleshooting: ['Sync your device in the Fitbit app.'],
  },
  {
    key: 'apple_health', label: 'Apple Health', maker: 'Apple', delivery: 'ios_app', readiness: 'native_app', device: 'iPhone and Apple Watch', colour: '#fa2d55', mark: 'A',
    metrics: ['steps', 'active_energy', 'total_energy', 'walking_distance', 'exercise_minutes', 'hrv_sdnn', 'resting_hr', 'respiratory_rate',
      'sleep_total', 'sleep_rem', 'sleep_deep', 'sleep_light', 'sleep_awake', 'workout_duration', 'workout_avg_hr', 'workout_max_hr', 'workout_energy',
      'weight', 'body_fat', 'lean_mass'],
    note: 'Needs the CoachMetric iPhone app. Apple Health data stays on your iPhone and can only be shared from an app installed there.',
    troubleshooting: ['In the iPhone Settings app, open Health, then Data Access & Devices, then CoachMetric to change what is shared.'],
  },
  {
    key: 'health_connect', label: 'Health Connect', maker: 'Android', delivery: 'android_app', readiness: 'native_app', device: 'Android phone', colour: '#3b7d4f', mark: 'H',
    metrics: ['steps', 'active_energy', 'total_energy', 'walking_distance', 'exercise_minutes', 'hrv_rmssd', 'resting_hr', 'respiratory_rate',
      'sleep_total', 'sleep_rem', 'sleep_deep', 'sleep_light', 'sleep_awake', 'workout_duration', 'workout_avg_hr', 'workout_max_hr', 'workout_energy',
      'weight', 'body_fat', 'lean_mass'],
    note: 'Needs the CoachMetric Android app. Health Connect data stays on your phone and can only be shared from an app installed there.',
    troubleshooting: ['Open Health Connect in Android settings, then App permissions, then CoachMetric.'],
  },
]
export const PROVIDER: Record<ProviderKey, ProviderInfo> = Object.fromEntries(PROVIDERS.map((p) => [p.key, p])) as Record<ProviderKey, ProviderInfo>
export const isProvider = (k: unknown): k is ProviderKey => typeof k === 'string' && k in PROVIDER
export const isMetric = (k: unknown): k is MetricKey => typeof k === 'string' && k in METRIC

// When two connected devices report the same thing, which one counts. A client can override this per
// measurement. Values from different providers are never added together.
const SLEEP_FIRST: ProviderKey[] = ['oura', 'whoop', 'garmin', 'google_health', 'apple_health', 'health_connect']
const ACTIVITY_FIRST: ProviderKey[] = ['garmin', 'google_health', 'apple_health', 'health_connect', 'oura', 'whoop']
const BODY_FIRST: ProviderKey[] = ['apple_health', 'health_connect', 'google_health', 'garmin', 'whoop', 'oura']
export function defaultPriority(metric: MetricKey): ProviderKey[] {
  const c = METRIC[metric].category
  return c === 'sleep' || c === 'recovery' ? SLEEP_FIRST : c === 'body' ? BODY_FIRST : ACTIVITY_FIRST
}

// The wizard's suggested starting choice: the everyday coaching measures on, the rest off until chosen.
export const SUGGESTED: MetricKey[] = ['steps', 'sleep_total', 'recovery_score', 'readiness_score', 'hrv_rmssd', 'hrv_sdnn', 'resting_hr', 'workout_duration', 'weight']

// The OAuth scopes a provider needs for a set of measurements (least privilege: nothing unasked for).
export function whoopScopes(metrics: MetricKey[]): string[] {
  const s = new Set<string>(['offline', 'read:profile'])
  for (const k of metrics) {
    const c = METRIC[k].category
    if (k === 'recovery_score' || k === 'hrv_rmssd' || k === 'resting_hr') s.add('read:recovery')
    if (c === 'sleep' || k === 'respiratory_rate' || k === 'recovery_score' || k === 'hrv_rmssd' || k === 'resting_hr') s.add('read:sleep')
    if (k === 'day_strain' || k === 'total_energy') s.add('read:cycles')
    if (c === 'training' && k !== 'day_strain') s.add('read:workout')
    if (k === 'weight') s.add('read:body_measurement')
  }
  return [...s]
}
