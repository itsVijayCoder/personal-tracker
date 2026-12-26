"use client"

import dynamic from "next/dynamic"

/* Opened by hand, so these are not part of what the page of a list loads. */

export const AccountSheet = dynamic(
  () => import("./account-sheet").then((file) => file.AccountSheet),
  { ssr: false },
)
export const TypeSheet = dynamic(() => import("./type-sheet").then((file) => file.TypeSheet), {
  ssr: false,
})
export const CategorySheet = dynamic(
  () => import("./category-sheet").then((file) => file.CategorySheet),
  { ssr: false },
)
