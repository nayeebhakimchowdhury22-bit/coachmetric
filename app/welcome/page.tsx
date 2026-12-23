import { WelcomeForm } from './WelcomeForm'

export default function Welcome() {
  return <WelcomeForm zones={Intl.supportedValuesOf('timeZone')} />
}
