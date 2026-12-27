"use client"

import { SettingRow } from "@/components/patterns/setting-row"
import { Switch } from "@/components/ui/switch"
import { CancelLink, HowOften } from "@/modules/timeline/ui"
import type { DateKey } from "@/shared/date"
import { isForSubscription, linkOf } from "../../domain"
import type { PartProps } from "./part"

/** How often an entry comes again, and for a subscription how it starts and where it ends. */
export function RepeatChoice({ draft, lists, change, today }: PartProps & { today: DateKey }) {
  const { repeat, isTrial, date, cancelUrl } = draft
  return (
    <>
      <HowOften
        repeat={repeat}
        onChange={(repeat) => {
          change({ do: "repeat", repeat })
        }}
      />
      {isForSubscription(draft, lists) && (
        <>
          <SettingRow
            title="Free trial"
            note={
              isTrial && date > today
                ? "It ends on the day under When"
                : "Nothing is charged before it ends"
            }
            control={
              <Switch
                checked={isTrial}
                onCheckedChange={(is) => {
                  change({ do: "trial", is, today })
                }}
              />
            }
          />
          <div className="pb-2">
            <CancelLink
              value={cancelUrl}
              onChange={(text) => {
                change({ do: "cancelUrl", text })
              }}
              // Somebody who has only typed the start of a link has made no mistake yet.
              isWrong={linkOf(draft) === undefined && !"https://".startsWith(cancelUrl.trim())}
            />
          </div>
        </>
      )}
    </>
  )
}
