import { Amount } from "@/components/patterns/amount"
import { GlanceTile, MiniBars } from "@/components/patterns/glance-tile"
import type { Glance } from "../../domain"

export function MoneyTile({ glance: { money } }: { glance: Glance }) {
  const today = money.days.at(-1) ?? 0
  return (
    <GlanceTile
      area="money"
      name="Money"
      chart={<MiniBars values={money.days} />}
      value={<Amount value={Math.abs(today)} size="tile" />}
      note={today < 0 ? "came back today" : "spent today"}
      href="/money"
    />
  )
}
