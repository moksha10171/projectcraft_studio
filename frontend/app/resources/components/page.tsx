import type { Metadata } from "next"
import { PartsPage } from "@/components/parts/parts-page"
import { generatePageMetadata } from "@/lib/metadata-utils"

export const metadata: Metadata = generatePageMetadata({
  title: "Electronic Components: Resistors, Capacitors, ICs and More",
  description: "Resistors, capacitors, transistors, ICs, diodes and modules with specifications, identification notes and safety notes.",
  path: "/resources/components",
})

export default function ComponentsPartsPage() {
  return <PartsPage family="components" title="Components" />
}
