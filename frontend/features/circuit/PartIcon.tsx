import { AudioLines, CircleDot, CloudRain, CloudSun, Cog, Droplets, Flame, Gamepad2, Gauge, Lightbulb, Monitor, PersonStanding, Radar, RectangleHorizontal, RotateCw, Rotate3d, Speaker, Sprout, Sun, Thermometer, ToggleRight, Tv, Wind, type LucideIcon } from 'lucide-react'
import { PART_INFO, type PartKind } from './parts'

const ICONS: Record<PartKind, LucideIcon> = { button: CircleDot, potentiometer: Gauge, led: Lightbulb, buzzer: Speaker, servo: Cog, lcd: Monitor, oled: Tv, light: Sun, temperature: Thermometer, motion: PersonStanding, distance: Radar, dht11: Droplets, dht22: Droplets, bme280: CloudSun, mpu6050: Rotate3d, resistor: RectangleHorizontal, relay: ToggleRight, joystick: Gamepad2, encoder: RotateCw, gas: Wind, flame: Flame, sound: AudioLines, soil: Sprout, rain: CloudRain }

/** A part's icon on a tile tinted by its tray group. */
export function PartIcon({ kind, size = 16 }: { kind: PartKind; size?: number }) {
  const Icon = ICONS[kind]
  return <span className="part-icon" data-category={PART_INFO[kind].category} aria-hidden="true"><Icon size={size} /></span>
}
