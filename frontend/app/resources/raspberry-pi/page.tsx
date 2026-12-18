import type { Metadata } from "next"
import { PartsPage } from "@/components/parts/parts-page"
import { generatePageMetadata } from "@/lib/metadata-utils"

export const metadata: Metadata = generatePageMetadata({
  title: "Raspberry Pi Parts: Boards, HATs and Accessories",
  description: "Raspberry Pi boards, HATs, cameras and accessories with GPIO specifications and Python code examples.",
  path: "/resources/raspberry-pi",
})

export default function RaspberryPiPartsPage() {
  return <PartsPage family="raspberry-pi" title="Raspberry Pi Parts" />
}
