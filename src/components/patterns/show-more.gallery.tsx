import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Amount } from "./amount"
import { Box } from "./box"
import { ListRow } from "./list-row"
import { ShowMore } from "./show-more"

const entries = ["Lunch", "Groceries", "Bus", "Coffee", "Books"].map((name, index) => ({
  id: name,
  name,
  amount: rupees((index + 1) * 120),
}))

const draw = ({ name, amount }: (typeof entries)[number]) => (
  <ListRow title={name} value={<Amount value={amount} />} />
)

export const showMore: GalleryEntry = {
  name: "show-more",
  states: {
    "More than three": () => (
      <Box>
        <ShowMore items={entries}>{draw}</ShowMore>
      </Box>
    ),
    "With older ones that could not be read": () => (
      <Box>
        <ShowMore
          items={entries.slice(0, 3)}
          total={117}
          older={{ label: "Show older entries", why: "No connection.", load: () => undefined }}
        >
          {draw}
        </ShowMore>
      </Box>
    ),
    "Three or fewer": () => (
      <Box>
        <ShowMore items={entries.slice(0, 2)}>{draw}</ShowMore>
      </Box>
    ),
  },
}
