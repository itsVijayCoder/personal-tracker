import type { GalleryEntry } from "@/components/gallery/entry"
import { ChartFrame } from "./chart-frame"

export const chartFrame: GalleryEntry = {
  name: "chart-frame",
  states: {
    "A drawing, and a table that only a screen reader finds": () => (
      <ChartFrame
        title="Two days"
        table={{
          columns: ["Day", "Amount"],
          rows: [
            { name: "Monday 21 December", values: [550_00] },
            { name: "Tuesday 22 December", values: [null] },
          ],
        }}
      >
        <svg aria-hidden className="mark block h-10 w-full">
          <rect width="60%" height="100%" rx={4} className="fill-money" />
        </svg>
      </ChartFrame>
    ),
  },
}
