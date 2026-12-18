import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { designs, isDesign } from "../../landing/designs"
import { Landing } from "../../landing/Landing"

export const metadata: Metadata = { robots: { index: false, follow: false } }
export const generateStaticParams = () => designs.map(({ value }) => ({ design: value }))

export default async function PreviewPage({ params }: { params: Promise<{ design: string }> }) {
  const { design } = await params
  if (!isDesign(design)) notFound()
  return <Landing initialDesign={design} />
}
