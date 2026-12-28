"use client"

import { Meter as MeterPrimitive } from "@base-ui/react/meter"
import { cva } from "class-variance-authority"
import { usePreferences } from "@/components/preferences/preferences"

const fill = cva(
  "mark h-full w-full! origin-left rounded-full transition-transform duration-(--time-fill) ease-out",
  { variants: { tone: { plain: "bg-money", near: "bg-near", over: "bg-destructive" } } },
)

interface MeterProps {
  value: number
  max: number
  tone?: "plain" | "near" | "over"
  label: string
}

/**
 * 99.9% is not 100%, so the number is cut, not rounded. Multiplied first, because 2900 / 10000 * 100
 * is a little less than 29.
 */
function inWords(value: number, max: number) {
  const percent = max > 0 ? `${Math.floor((value * 100) / max)}%` : value > 0 ? "" : "0%"
  return [percent, value > max ? "over" : ""].filter(Boolean).join(", ")
}

/** How much of a limit is used. Over it, the bar is full and says so. Hidden, it only shows. */
export function Meter({ value, max, tone = "plain", label }: MeterProps) {
  const { hidden } = usePreferences()
  const used = Math.max(value, 0)
  const part = used >= max && used > 0 ? 1 : max > 0 ? used / max : 0
  return (
    <MeterPrimitive.Root
      aria-label={label}
      value={part * 100}
      getAriaValueText={() => (hidden ? "hidden" : inWords(used, max))}
    >
      <MeterPrimitive.Track className="mark h-1.5 overflow-hidden rounded-full bg-track">
        <MeterPrimitive.Indicator
          data-slot="meter-fill"
          className={fill({ tone })}
          style={{ transform: `scaleX(${part})` }}
        />
      </MeterPrimitive.Track>
    </MeterPrimitive.Root>
  )
}
