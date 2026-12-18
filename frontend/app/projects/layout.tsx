import type { Metadata } from "next"
import { generatePageMetadata } from "@/lib/metadata-utils"

export const metadata: Metadata = generatePageMetadata({
    title: "Examples - ProjectCraft",
    description: "Eleven Arduino and Raspberry Pi examples, from a blinking LED to a tilt alarm, each with its wiring and libraries. Open one in ProjectCraft Studio to build and run it.",
    path: "/projects",
    keywords: [
        "coding project library",
        "example sketches",
        "arduino project list",
        "raspberry pi projects",
        "coding for beginners",
    ],
})

export default function ProjectsLayout({
    children,
}: {
    children: React.ReactNode
}) {
    return <>{children}</>
}
