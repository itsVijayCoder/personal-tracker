"use client"

import dynamic from "next/dynamic"
import { RowsLoading } from "@/components/patterns/rows-loading"

/** Opened by hand, so it is not part of what the page loads. */
export const ItemSheet = dynamic(() => import("./item-sheet").then((file) => file.ItemSheet), {
  ssr: false,
})

export const HowSheet = dynamic(() => import("./how-sheet").then((file) => file.HowSheet), {
  ssr: false,
})

export const EvenSheet = dynamic(() => import("./even-sheet").then((file) => file.EvenSheet), {
  ssr: false,
})

export const LoanPlanSheet = dynamic(
  () => import("./loan-plan-sheet").then((file) => file.LoanPlanSheet),
  { ssr: false },
)

/** What is below the name of a person. */
export const OnePerson = dynamic(() => import("./one-person").then((file) => file.OnePerson), {
  ssr: false,
  loading: RowsLoading,
})

/** What is below the horizon. The figure comes first. */
export const HomeLists = dynamic(() => import("./home-lists").then((file) => file.HomeLists), {
  ssr: false,
  loading: RowsLoading,
})

/** What is below the bar of Plan. */
export const PlanLists = dynamic(() => import("./plan-lists").then((file) => file.PlanLists), {
  ssr: false,
  loading: RowsLoading,
})

/** The whole page of what repeats. Its frame comes first, so that no other page carries it. */
export const BillsAndSubscriptions = dynamic(
  () => import("./repeating-lists").then((file) => file.BillsAndSubscriptions),
  { ssr: false, loading: RowsLoading },
)
