import type { Metadata } from "next"
import { PartsPage } from "@/components/parts/parts-page"
import { generatePageMetadata } from "@/lib/metadata-utils"

export const metadata: Metadata = generatePageMetadata({
  title: "Parts Library: Arduino, ESP32, Raspberry Pi and Components",
  description: "Boards, sensors, displays and components for Arduino, ESP32 and Raspberry Pi, each with its specifications, wiring notes and example code.",
  path: "/resources",
})

export default function PartsLibraryPage() {
  return <PartsPage family="all" title="Parts" />
}
