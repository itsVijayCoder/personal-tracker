"use client"

import { clearSearch } from "@/client/stores/entry-search"
import { Box } from "@/components/patterns/box"
import { ListRow } from "@/components/patterns/list-row"
import { Icon } from "@/components/patterns/icon"

const forward = <Icon name="forward" className="size-4.5 text-muted-foreground" />

/** Leads to every entry, with nothing searched yet, and to what comes again. Back keeps what was. */
export function MoneyLinks() {
  return (
    <Box>
      <ListRow title="All entries" href="/money/entries" onPress={clearSearch} value={forward} />
      <ListRow title="Bills and subscriptions" href="/money/bills" value={forward} />
    </Box>
  )
}
