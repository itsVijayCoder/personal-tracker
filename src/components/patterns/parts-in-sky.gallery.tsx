import type { CSSProperties } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { PartsInSky } from "./parts-in-sky"

const Example = ({ amounts, warmth }: { amounts: readonly number[]; warmth: number }) => (
  <div className="relative isolate pt-4 text-on-sky [--page-left:20px] [--page-right:20px]">
    <div
      aria-hidden
      style={{ "--warmth": warmth } as CSSProperties}
      className="mark sky absolute inset-0 -z-10"
    />
    <PartsInSky
      label="What it is for"
      parts={["Bills", "Cards", "Cushion", "Safe"].map((label, at) => ({
        ...{ key: label, label, value: rupees(amounts[at] ?? 0) },
        colour: (["part-1", "part-2", "part-3", "part-4"] as const)[at] ?? "part-1",
      }))}
    />
  </div>
)

export const partsInSky: GalleryEntry = {
  name: "parts-in-sky",
  states: {
    "Enough for everything": () => <Example amounts={[22_000, 3_000, 5_000, 20_000]} warmth={0} />,
    "Nothing left but some of the cushion": () => (
      <Example amounts={[22_000, 3_000, 2_000, 0]} warmth={1} />
    ),
    "Nothing at all": () => <Example amounts={[0, 0, 0, 0]} warmth={0.5} />,
  },
}
