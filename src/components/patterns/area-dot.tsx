import { cva } from "class-variance-authority"
import type { Area } from "@/shared/area"

const names: Record<Area, string> = {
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

/** Which part of life something belongs to. The colour is never the only sign of it. */
export function AreaDot({ area }: { area: Area }) {
  return <span role="img" aria-label={names[area]} title={names[area]} className={dot({ area })} />
}
