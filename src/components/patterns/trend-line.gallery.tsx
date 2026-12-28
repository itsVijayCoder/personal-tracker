import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Box } from "./box"
import { TrendLine } from "./trend-line"

const names = ["Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Now"]
const Example = ({ values }: { values: readonly (number | null)[] }) => (
  <Box>
    <TrendLine
      title="An example"
      points={values.map((value, at) => {
        const name = names[at] ?? ""
        return {
          name,
          value: value === null ? null : rupees(value),
          ...(at % 2 === 0 && { label: name }),
        }
      })}
    />
  </Box>
)

export const trendLine: GalleryEntry = {
  name: "trend-line",
  states: {
    "Six months": () => (
      <Example values={[52_000, 61_000, 58_500, 74_000, 70_200, 82_000, 85_861]} />
    ),
    "Below zero": () => (
      <Example values={[-40_000, -31_000, -12_000, 4_000, 9_000, 22_000, 31_000]} />
    ),
    "Known since October": () => (
      <Example values={[null, null, null, null, 42_000, 51_000, 48_000]} />
    ),
    "Known since today": () => <Example values={[null, null, null, null, null, null, 48_000]} />,
    "No change": () => <Example values={[5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000]} />,
  },
}
