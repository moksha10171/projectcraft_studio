import type { Metadata } from "next"
import { PartDetailPage } from "@/components/parts/part-detail-page"
import { partMetadata, partSlugs } from "@/lib/part-detail"

type Props = { params: Promise<{ slug: string }> }

export const dynamicParams = false

export function generateStaticParams() {
  return partSlugs("components")
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return partMetadata("components", (await params).slug)
}

export default async function ComponentPartPage({ params }: Props) {
  return <PartDetailPage family="components" slug={(await params).slug} />
}
