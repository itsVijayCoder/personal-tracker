import { cva } from "class-variance-authority"
import type { Area } from "@/shared/area"

export const areaNames: Record<Area, string> = {
  money: "Money",
  health: "Health",
  ideas: "Ideas",
  documents: "Documents",
}

const dot = cva("mark inline-block size-2.25 shrink-0 rounded-full", {
  variants: {
    area: {
      money: "bg-money",
      health: "bg-health",
      ideas: "bg-ideas",
      documents: "bg-documents",
    },
  },
})

/**
 * Which part of life something belongs to. The colour is never the only sign of it: the dot has a
 * name, unless that stands beside it.
 */
export function AreaDot({ area, isNamed = true }: { area: Area; isNamed?: boolean }) {
  if (!isNamed) return <span aria-hidden className={dot({ area })} />
  return (
    <span
      role="img"
      aria-label={areaNames[area]}
      title={areaNames[area]}
      className={dot({ area })}
    />
  )
}
