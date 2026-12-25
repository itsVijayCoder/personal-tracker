interface Range {
  from: number
  /** Said after the value: "26.5, over". States where it is, and judges nothing. */
  name: string
  healthy?: boolean
}

interface RangeBarProps {
  value: number
  ranges: readonly [Range, ...Range[]]
  /** Where the last range ends on the bar. */
  max: number
  label: string
}

/** Where a number lies among ranges that everybody uses, such as those of the BMI. */
export function RangeBar({ value, ranges, max, label }: RangeBarProps) {
  const min = ranges[0].from
  const part = (Math.min(Math.max(value, min), max) - min) / (max - min)
  const current = ranges.findLast(({ from }) => value >= from) ?? ranges[0]

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.min(Math.max(value, min), max)}
      aria-valuetext={`${value}, ${current.name}`}
      className="relative overflow-x-clip py-1.5"
    >
      <div className="flex gap-0.5">
        {ranges.map(({ from, healthy }, index) => (
          <div
            key={from}
            className="basis-0"
            style={{ flexGrow: (ranges[index + 1]?.from ?? max) - from }}
          >
            <div
              className={`mark h-2.5 ${healthy ? "bg-health" : "bg-border"} ${index === 0 ? "rounded-l-full" : ""} ${index === ranges.length - 1 ? "rounded-r-full" : ""}`}
            />
            <span className="mt-1.25 block text-xs text-muted-foreground">{from}</span>
          </div>
        ))}
      </div>
      <div
        className="absolute inset-x-0 top-0 transition-transform duration-(--time-fill) ease-out"
        style={{ transform: `translateX(${part * 100}%)` }}
      >
        <div
          data-slot="range-marker"
          className="mark h-5.5 w-1 rounded-full bg-foreground ring-2 ring-card transition-transform duration-(--time-fill) ease-out"
          // Stands inside the bar at both ends.
          style={{ transform: `translateX(${part * -100}%)` }}
        />
      </div>
    </div>
  )
}
