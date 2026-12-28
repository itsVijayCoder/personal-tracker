"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { type ReactNode, Suspense } from "react"
import { Box } from "@/components/patterns/box"
import type { IconName } from "@/components/patterns/icon"
import { PageHeader } from "@/components/patterns/page-header"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { buttonVariants } from "@/components/ui/button"
import type { MoneyLists } from "../domain"
import { useLists } from "./use-lists"
import { WithLists } from "./with-lists"

interface Found {
  name: string
  icon: IconName
  content: ReactNode
}

interface OnePageProps {
  /** Until its own name is there. */
  title: string
  back: string
  find: (lists: MoneyLists, id: string) => Found | null
  /** What is said when there is no such thing, and where all of them are. */
  missing: { text: string; href: string; label: string }
}

/** The page of one thing of the owner. Its id is in the address, which a fixed page does not know at first. */
export const OnePage = (props: OnePageProps) => (
  <Suspense
    fallback={
      <>
        <PageHeader title={props.title} back={props.back} isInside />
        <RowsLoading />
      </>
    }
  >
    <Asked {...props} />
  </Suspense>
)

function Asked({ title, back, find, missing }: OnePageProps) {
  const id = useSearchParams().get("id")
  const lists = useLists()
  const found = lists.is === "there" && id !== null ? find(lists.data, id) : null
  return (
    <>
      <PageHeader title={found?.name ?? title} icon={found?.icon} back={back} isInside />
      <WithLists>
        {() =>
          found?.content ?? (
            <Box>
              <div className="py-4">
                <p>{missing.text}</p>
                <Link href={missing.href} className={buttonVariants({ className: "mt-3" })}>
                  {missing.label}
                </Link>
              </div>
            </Box>
          )
        }
      </WithLists>
    </>
  )
}
