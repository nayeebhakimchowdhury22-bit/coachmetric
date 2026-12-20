import { PageHeader } from '@/components/PageHeader'
import { ImportForm } from './ImportForm'

export const dynamic = 'force-dynamic'

export default function MotionImport() {
  return (
    <>
      <PageHeader back={{ href: '/admin/motion', label: 'Exercise animations' }} title="Import animation files"
        sub="Add the catalogue, the renderer and the motion manifest. Re-importing the same files changes nothing." />
      <section className="card">
        <p>Choose any of these from the unzipped packs, in one go or separately:</p>
        <ul className="small">
          <li><strong>exercises.json</strong> (catalogue pack): adds or updates exercises by their exact ID. YouTube links in it are ignored.</li>
          <li><strong>vector.js</strong> and <strong>press.js</strong> (motion pack, source folder): the drawing code, kept as a new renderer version.</li>
          <li><strong>manifest.json</strong> (motion pack): adds new or changed animations, all waiting for review. IDs with no matching exercise are listed and left alone.</li>
        </ul>
        <ImportForm />
      </section>
    </>
  )
}
