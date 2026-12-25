import type { GalleryEntry } from "@/components/gallery/entry"
import { Box } from "./box"
import { RangeBar } from "./range-bar"

function Bmi({ value }: { value: number }) {
  return (
    <Box>
      <div className="pt-3 pb-2">
        <RangeBar
          label="BMI"
          value={value}
          max={35}
          ranges={[
            { from: 15, name: "under" },
            { from: 18.5, name: "healthy", healthy: true },
            { from: 25, name: "over" },
            { from: 30, name: "well over" },
          ]}
        />
      </div>
    </Box>
  )
}

export const rangeBar: GalleryEntry = {
  name: "range-bar",
  states: {
    "Among the ranges": () => <Bmi value={26.5} />,
    "Past the end": () => <Bmi value={41} />,
  },
}
