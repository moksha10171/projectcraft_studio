// A still picture of Studio running the DHT22 example, drawn with the site's own colours.
// It is decorative: screen readers get one label, not the code.

const CODE: { text: string; tone?: "key" | "num" | "str" | "dim" }[][] = [
  [{ text: "#include", tone: "dim" }, { text: " <DHT.h>" }],
  [{ text: "DHT dht(" }, { text: "2", tone: "num" }, { text: ", DHT22);" }],
  [],
  [{ text: "void", tone: "key" }, { text: " setup() {" }],
  [{ text: "  Serial.begin(" }, { text: "9600", tone: "num" }, { text: ");" }],
  [{ text: "  dht.begin();" }],
  [{ text: "}" }],
  [],
  [{ text: "void", tone: "key" }, { text: " loop() {" }],
  [{ text: "  float", tone: "key" }, { text: " t = dht.readTemperature();" }],
  [{ text: "  Serial.print(" }, { text: "\"Temperature: \"", tone: "str" }, { text: ");" }],
  [{ text: "  Serial.println(t, " }, { text: "1", tone: "num" }, { text: ");" }],
  [{ text: "}" }],
]

const TONE = {
  key: "text-primary",
  num: "text-amber-700 dark:text-amber-200",
  str: "text-amber-700 dark:text-amber-200",
  dim: "text-muted-foreground",
} as const

export function StudioPreview() {
  return (
    <div
      role="img"
      aria-label="Studio running the DHT22 example: code on the left, a passed wiring check and serial output on the right"
      className="min-w-0 overflow-hidden rounded-xl border border-border bg-card"
    >
      <div aria-hidden="true" className="flex h-11 items-center gap-3 border-b border-border px-4 text-[13px] text-muted-foreground">
        <span className="font-semibold text-foreground">arduino-dht22</span>
        <span>Uno</span>
        <span className="flex-1" />
        <span className="rounded-lg border border-border px-2.5 py-1 text-foreground">Compile</span>
        <span className="rounded-lg bg-primary px-2.5 py-1 font-semibold text-primary-foreground">Run</span>
      </div>
      <div aria-hidden="true" className="grid sm:grid-cols-[1.3fr_1fr]">
        <pre className="overflow-hidden border-b border-border px-5 py-4 font-mono text-[12.5px] leading-[1.8] text-foreground/85 sm:border-b-0 sm:border-r">
          {CODE.map((line, row) => (
            <div key={row}>
              {line.length === 0 ? " " : line.map((part, index) => (
                <span key={index} className={part.tone ? TONE[part.tone] : undefined}>{part.text}</span>
              ))}
            </div>
          ))}
        </pre>
        <div className="flex flex-col">
          <div className="space-y-3 border-b border-border p-4">
            <span className="block text-xs font-semibold text-muted-foreground">Wiring</span>
            <svg viewBox="0 0 220 100" className="w-full" fill="none">
              <rect x="8" y="10" width="96" height="80" rx="6" className="fill-muted stroke-border" />
              <text x="56" y="55" textAnchor="middle" className="fill-muted-foreground" fontSize="11">Uno</text>
              <rect x="150" y="30" width="56" height="40" rx="6" className="fill-muted stroke-primary" />
              <text x="178" y="54" textAnchor="middle" className="fill-primary" fontSize="10">DHT22</text>
              <path d="M104 34h46M104 50h46M104 66h46" className="stroke-primary" strokeWidth="1.5" />
            </svg>
            <span className="block text-xs text-primary">Wiring Check Passed</span>
          </div>
          <div className="space-y-1 p-4 font-mono text-xs leading-[1.8] text-foreground/85">
            <span className="mb-1 block font-sans font-semibold text-muted-foreground">Serial</span>
            <span className="block">Temperature: 24.1</span>
            <span className="block">Temperature: 24.2</span>
            <span className="block">Temperature: 24.2</span>
          </div>
        </div>
      </div>
    </div>
  )
}
