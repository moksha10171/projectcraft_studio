import arduino from "@/data/resources/arduino-resources.json"
import esp32 from "@/data/resources/esp32-resources.json"
import raspberryPi from "@/data/resources/raspberry-pi-resources.json"
import components from "@/data/resources/components-resources.json"
import { SKETCHFAB_MODELS } from "@/lib/arduino-3d-models"

export type PartFamily = "arduino" | "esp32" | "raspberry-pi" | "components"

/** One card in the Parts library: only what the list shows, so the client gets a small payload. */
export interface PartSummary {
  family: PartFamily
  slug: string
  name: string
  type: string
  shortDesc: string
  has3D: boolean
}

interface RawPart { slug: string; name: string; category: string; shortDesc: string }

export const PART_FAMILIES: { id: PartFamily; label: string; parts: RawPart[] }[] = [
  { id: "arduino", label: "Arduino", parts: [...arduino.boards, ...arduino.components] },
  { id: "esp32", label: "ESP32", parts: esp32.boards },
  { id: "raspberry-pi", label: "Raspberry Pi", parts: [...raspberryPi.boards, ...raspberryPi.components] },
  { id: "components", label: "Components", parts: components.components },
]

export function partSummaries(family?: PartFamily): PartSummary[] {
  return PART_FAMILIES.filter((f) => !family || f.id === family).flatMap((f) =>
    f.parts.map((p) => ({
      family: f.id,
      slug: p.slug,
      name: p.name,
      type: p.category,
      shortDesc: p.shortDesc,
      // Only the Arduino pages show a 3D model today.
      has3D: f.id === "arduino" && !!SKETCHFAB_MODELS[p.slug],
    })),
  )
}
