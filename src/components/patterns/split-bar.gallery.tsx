import type { GalleryEntry } from "@/components/gallery/entry"
import { Box } from "./box"
import { ListRow } from "./list-row"
import { PartKey, SplitBar } from "./split-bar"

const six = ["part-1", "part-2", "part-3", "part-5", "part-6", "part-4"] as const
const accounts = ["ink", "blue", "steel", "indigo", "teal", "violet", "plum", "clay"] as const

export const splitBar: GalleryEntry = {
  name: "split-bar",
  states: {
    "Four parts": () => (
      <SplitBar
        label="Where the salary goes"
        parts={[
          { key: "bills", label: "Bills", value: 42, colour: "part-1" },
          { key: "spending", label: "Spending", value: 30, colour: "part-2" },
          { key: "goals", label: "Goals", value: 20, colour: "part-3" },
          { key: "left", label: "Left", value: 8, colour: "part-4" },
        ]}
      />
    ),
    "Eight accounts": () => (
      <SplitBar
        label="Accounts"
        parts={accounts.map((name) => ({
          key: name,
          label: name,
          value: 1,
          colour: `account-${name}`,
        }))}
      />
    ),
    "Six parts, with their colours in a list": () => (
      <Box>
        <div className="py-3">
          <SplitBar
            label="Where it goes"
            parts={six.map((colour) => ({ key: colour, label: colour, value: 1, colour }))}
          />
        </div>
        {six.map((colour) => (
          <ListRow key={colour} isSlim lead={<PartKey colour={colour} />} title={colour} />
        ))}
      </Box>
    ),
    "A very small part, and one of zero": () => (
      <SplitBar
        label="How you pay"
        parts={[
          { key: "bank", label: "Main bank", value: 9990, colour: "account-blue" },
          { key: "cash", label: "Cash", value: 10, colour: "account-steel" },
          { key: "card", label: "Card", value: 0, colour: "account-ink" },
        ]}
      />
    ),
  },
}
