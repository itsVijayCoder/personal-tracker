"use client"

import dynamic from "next/dynamic"
import { RowsLoading } from "@/components/patterns/rows-loading"

/** Opened by hand, so it is not part of what the page loads. */
export const ItemSheet = dynamic(() => import("./item-sheet").then((file) => file.ItemSheet), {
  ssr: false,
})

/** The whole page of what repeats. Its frame comes first, so that no other page carries it. */
export const BillsAndSubscriptions = dynamic(
  () => import("./repeating-lists").then((file) => file.BillsAndSubscriptions),
  { ssr: false, loading: RowsLoading },
)
