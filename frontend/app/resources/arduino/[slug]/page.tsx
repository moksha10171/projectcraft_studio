import type { Metadata } from "next"
import { PartDetailPage } from "@/components/parts/part-detail-page"
import { partMetadata, partSlugs } from "@/lib/part-detail"

type Props = { params: Promise<{ slug: string }> }

export const dynamicParams = false

export function generateStaticParams() {
  return partSlugs("arduino")
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return partMetadata("arduino", (await params).slug)
}

export default async function ArduinoPartPage({ params }: Props) {
  return <PartDetailPage family="arduino" slug={(await params).slug} />
}
