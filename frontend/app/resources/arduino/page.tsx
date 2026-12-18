import type { Metadata } from "next"
import { PartsPage } from "@/components/parts/parts-page"
import { generatePageMetadata } from "@/lib/metadata-utils"

export const metadata: Metadata = generatePageMetadata({
  title: "Arduino Parts: Boards, Sensors and Modules",
  description: "Arduino boards, sensors, displays, motors and modules with specifications, wiring notes and C++ code examples.",
  path: "/resources/arduino",
})

export default function ArduinoPartsPage() {
  return <PartsPage family="arduino" title="Arduino Parts" />
}
