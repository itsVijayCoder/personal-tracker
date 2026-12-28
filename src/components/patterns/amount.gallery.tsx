import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Amount } from "./amount"

const value = rupees(1500)

export const amount: GalleryEntry = {
  name: "amount",
  states: {
    Sizes: () => (
      <div className="grid justify-items-start gap-2">
        <Amount value={rupees(7433)} size="figure" />
        <Amount value={rupees(7433)} size="title" />
        <Amount value={rupees(7433)} size="sum" />
        <Amount value={rupees(7433)} />
        <Amount value={rupees(7433)} size="small" />
        <Amount value={rupees(7433)} size="note" />
      </div>
    ),
    "Plain, in, out, moved, muted": () => (
      <div className="flex flex-wrap gap-4">
        <Amount value={value} />
        <Amount value={value} tone="in" />
        <Amount value={value} tone="out" />
        <Amount value={value} tone="moved" />
        <Amount value={value} tone="muted" />
      </div>
    ),
    "Always with a sign, never with one": () => (
      <div className="flex flex-wrap gap-4">
        <Amount value={value} sign="always" />
        <Amount value={-value} sign="always" />
        <Amount value={-value} sign="never" />
      </div>
    ),
    "Below zero, and twelve digits": () => (
      <div className="grid justify-items-start gap-2">
        <Amount value={rupees(-7433)} size="figure" />
        <Amount value={rupees(9_999_999_999.99)} size="figure" />
        <Amount value={rupees(9_999_999_999.99)} />
      </div>
    ),
  },
}
