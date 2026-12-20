import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Landing } from "../../../landing/Landing"
import { dials } from "../../../landing/dials"
import { Study } from "../../../landing/dials/Study"
import "../../../landing/openings/base.css"

export const generateStaticParams = () => dials.map(({ id }) => ({ dial: id }))
type Props = { params: Promise<{ dial: string }> }

async function selected({ params }: Props) {
  const { dial } = await params
  const choice = dials.find(item => item.id === dial)
  if (!choice) notFound()
  return choice
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const choice = await selected(props)
  return { title: choice.name + " · Silicon Omni", robots: { index: false, follow: false } }
}

export default async function DialPage(props: Props) {
  const { id } = await selected(props)
  return <Landing design="passage" dial={id}>
    <section className="opening" data-opening="zoom" aria-label="How Silicon Omni powers your agent">
      <Study kind={id} />
    </section>
  </Landing>
}
