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
    "Day by day": () => (
      <Box>
        <TrendLine
          title="An example"
          points={names.map((name, at) => ({
            ...{
              name,
              at: at / 6,
              value: rupees([12_000, 9_500, 7_000, 4_200, 9_800][at % 5] ?? 0),
            },
            ...(at < 6 && { label: name }),
          }))}
          steps={Array.from({ length: 48 }, (_, day) => ({
            at: day / 48,
            value: rupees(((day * 7) % 48) * 300 + 1_200),
          }))}
        />
      </Box>
    ),
    "No change": () => <Example values={[5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000]} />,
  },
}
