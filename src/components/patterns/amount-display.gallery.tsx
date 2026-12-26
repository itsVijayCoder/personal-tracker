import type { GalleryEntry } from "@/components/gallery/entry"
import { AmountDisplay } from "./amount-display"

const nothing = () => undefined

export const amountDisplay: GalleryEntry = {
  name: "amount-display",
  states: {
    "Nothing yet": () => <AmountDisplay written="" amount={null} onEnter={nothing} />,
    "An amount": () => (
      <AmountDisplay written="570" amount={570_00} onEnter={nothing}>
        Safe to spend: ₹6,863.
      </AmountDisplay>
    ),
    "A sum": () => (
      <AmountDisplay written="570+120" amount={690_00} onEnter={nothing}>
        Main bank shows only ₹500. Safe to spend: ₹6,743.
      </AmountDisplay>
    ),
    "A long one": () => (
      <AmountDisplay written="9999999.99" amount={99_99_999_99} onEnter={nothing}>
        Safe to spend: ₹0.
      </AmountDisplay>
    ),
    "Filled in while amounts are hidden": () => (
      <AmountDisplay written="1801" amount={1_801_00} onEnter={nothing} isHidden>
        Not new spending.
      </AmountDisplay>
    ),
    "Not saved": () => (
      <AmountDisplay
        written="570"
        amount={570_00}
        onEnter={nothing}
        wrong="This category is hidden. Choose another one."
      />
    ),
    "A sum without a result": () => (
      <AmountDisplay written="100÷0" amount={null} onEnter={nothing} />
    ),
  },
}
