"use client"

import { clearSearch } from "@/client/stores/entry-search"
import { Box } from "@/components/patterns/box"
import { ListRow } from "@/components/patterns/list-row"
import { Icon } from "@/components/patterns/icon"

/** Leads to every entry, with nothing searched yet. Back keeps what was. */
export function AllEntriesLink() {
  return (
    <Box>
      <ListRow
        title="All entries"
        href="/money/entries"
        onPress={clearSearch}
        value={<Icon name="forward" className="size-4.5 text-muted-foreground" />}
      />
    </Box>
  )
}
