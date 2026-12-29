import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Amount } from "./amount"
import { AreaDot } from "./area-dot"
import { Box } from "./box"
import { ListRow, RowDay, RowIcon, RowMark } from "./list-row"

export const listRow: GalleryEntry = {
  name: "list-row",
  states: {
    "A day, an area, an icon, nothing in front": () => (
      <Box>
        <ListRow
          lead={<RowDay date="2026-12-29" />}
          title="Gym"
          value={<Amount value={rupees(1500)} tone="out" sign="always" />}
          onPress={() => undefined}
        />
        <ListRow lead={<AreaDot area="health" />} title="Weight" value="78.4 kg" />
        <ListRow
          lead={<RowIcon name="documents" />}
          title="Documents"
          note="4 expiry dates"
          href="/gallery"
        />
        <ListRow title="Passport" note="12 August 2027" value="230 days" />
      </Box>
    ),
    "An account, a type": () => (
      <Box>
        <ListRow lead={<RowMark name="card" colour="violet" />} title="Everyday card" />
        <ListRow lead={<RowMark name="bank" colour="ink" />} title="Main bank" />
        <ListRow lead={<RowMark name="wallet" />} title="Wallet" note="Not used" />
      </Box>
    ),
    "Against a limit": () => (
      <Box>
        {(["plain", "near", "over"] as const).map((tone, at) => (
          <ListRow
            key={tone}
            lead={<RowMark name="food" />}
            title="Food"
            used={{ value: 5 + at * 4, max: 10, tone }}
            note={["₹5 left of ₹10", "Only ₹1 left of ₹10", "₹3 over your ₹10 budget"][at]}
            value={<Amount value={rupees(5 + at * 4)} />}
          />
        ))}
      </Box>
    ),
    Slim: () => (
      <Box>
        <ListRow
          isSlim
          lead={<AreaDot area="money" />}
          title="Vegetables"
          value={<Amount value={rupees(260)} />}
          href="/gallery"
        />
        <ListRow isSlim lead={<AreaDot area="health" />} title="Weight" value="78.4 kg" />
      </Box>
    ),
    Off: () => (
      <Box>
        <ListRow
          title="Video streaming"
          note="Cancelled"
          value={<Amount value={rupees(649)} />}
          tone="off"
        />
      </Box>
    ),
    "A long name and twelve digits": () => (
      <Box>
        <ListRow
          title="A savings account with a very long name"
          note="Main bank"
          value={<Amount value={rupees(9_999_999_999.99)} />}
          onPress={() => undefined}
        />
      </Box>
    ),
  },
}
