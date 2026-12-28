"use client"

import { Box } from "@/components/patterns/box"
import { Icon } from "@/components/patterns/icon"
import { ListRow } from "@/components/patterns/list-row"

/** Leads to what comes again, until the page of plans does. */
export const RepeatingLink = () => (
  <Box>
    <ListRow
      title="Bills and subscriptions"
      href="/money/bills"
      value={<Icon name="forward" className="size-4.5 text-muted-foreground" />}
    />
  </Box>
)
