import type { Metadata } from "next"
import { PartDetailPage } from "@/components/parts/part-detail-page"
import { partMetadata, partSlugs } from "@/lib/part-detail"

type Props = { params: Promise<{ slug: string }> }

export const dynamicParams = false

export function generateStaticParams() {
  return partSlugs("esp32")
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return partMetadata("esp32", (await params).slug)
}

export default async function Esp32PartPage({ params }: Props) {
  return <PartDetailPage family="esp32" slug={(await params).slug} />
}
