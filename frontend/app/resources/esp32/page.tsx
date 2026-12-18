import type { Metadata } from "next"
import { PartsPage } from "@/components/parts/parts-page"
import { generatePageMetadata } from "@/lib/metadata-utils"

export const metadata: Metadata = generatePageMetadata({
  title: "ESP32 and ESP8266 Parts",
  description: "ESP32 and ESP8266 Wi-Fi and Bluetooth boards and modules with specifications, pinouts and code examples. Studio does not simulate them.",
  path: "/resources/esp32",
})

export default function ESP32PartsPage() {
  return <PartsPage family="esp32" title="ESP32 Parts" />
}
