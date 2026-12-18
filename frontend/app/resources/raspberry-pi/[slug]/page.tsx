import type { Metadata } from "next"
import { PartDetailPage } from "@/components/parts/part-detail-page"
import { partMetadata, partSlugs } from "@/lib/part-detail"

type Props = { params: Promise<{ slug: string }> }

export const dynamicParams = false

export function generateStaticParams() {
  return partSlugs("raspberry-pi")
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return partMetadata("raspberry-pi", (await params).slug)
}

export default async function RaspberryPiPartPage({ params }: Props) {
  return <PartDetailPage family="raspberry-pi" slug={(await params).slug} />
}
