"use client"

import dynamic from "next/dynamic"
import { RowsLoading } from "@/components/patterns/rows-loading"

/* Opened by hand, so these are not part of what the page of a list loads. */

export const AccountSheet = dynamic(
  () => import("./account-sheet").then((file) => file.AccountSheet),
  { ssr: false },
)
export const CheckSheet = dynamic(() => import("./check-sheet").then((file) => file.CheckSheet), {
  ssr: false,
})
export const TypeSheet = dynamic(() => import("./type-sheet").then((file) => file.TypeSheet), {
  ssr: false,
})
export const CategorySheet = dynamic(
  () => import("./category-sheet").then((file) => file.CategorySheet),
  { ssr: false },
)

export const MonthBudgetSheet = dynamic(
  () => import("./budget-sheets").then((file) => file.MonthBudgetSheet),
  { ssr: false },
)
export const OfferSheet = dynamic(() => import("./budget-sheets").then((file) => file.OfferSheet), {
  ssr: false,
})

export const GoalSheet = dynamic(() => import("./goal-sheet").then((file) => file.GoalSheet), {
  ssr: false,
})
export const GoalFormSheet = dynamic(
  () => import("./goal-forms").then((file) => file.GoalFormSheet),
  { ssr: false },
)
/** Asked by a change that takes away what goals hold, which is seldom. */
export const AskedGoals = dynamic(() => import("./from-goals").then((file) => file.AskedGoals), {
  ssr: false,
})
export const OverSheet = dynamic(() => import("./from-goals").then((file) => file.OverSheet), {
  ssr: false,
})

export const MoveToLoanSheet = dynamic(
  () => import("./move-to-loan-sheet").then((file) => file.MoveToLoanSheet),
  { ssr: false },
)

/* What a page of its own shows. A page loads its frame first, so that no other page carries it. */

export const AccountList = dynamic(
  () => import("./account-list").then((file) => file.AccountList),
  { ssr: false, loading: RowsLoading },
)
export const AllEntries = dynamic(() => import("./all-entries").then((file) => file.AllEntries), {
  ssr: false,
  loading: RowsLoading,
})
export const CategoryList = dynamic(
  () => import("./category-list").then((file) => file.CategoryList),
  { ssr: false, loading: RowsLoading },
)
export const TypeList = dynamic(() => import("./type-list").then((file) => file.TypeList), {
  ssr: false,
  loading: RowsLoading,
})

/** What is below the skyline of Spending. The figure comes first. */
export const SpendingLists = dynamic(
  () => import("./spending-lists").then((file) => file.SpendingLists),
  { ssr: false, loading: RowsLoading },
)
/** What is below the bars of Income. */
export const IncomeLists = dynamic(
  () => import("./income-lists").then((file) => file.IncomeLists),
  { ssr: false, loading: RowsLoading },
)
/** What is below the figure of Accounts. */
export const AccountsBelow = dynamic(
  () => import("./accounts-below").then((file) => file.AccountsBelow),
  { ssr: false, loading: RowsLoading },
)
/** What is below the name of one account, and of one category. */
export const OneAccount = dynamic(() => import("./one-account").then((file) => file.OneAccount), {
  ssr: false,
  loading: RowsLoading,
})
export const OneCategory = dynamic(
  () => import("./one-category").then((file) => file.OneCategory),
  { ssr: false, loading: RowsLoading },
)
