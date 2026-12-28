"use client"

import type { MoneyLists } from "../domain"
import { iconOf } from "./account-type"
import { OneAccount } from "./later"
import { OnePage } from "./one-page"

function find(lists: MoneyLists, id: string) {
  const account = lists.accounts.find((one) => one.id === id)
  if (account === undefined) return null
  const content = <OneAccount key={id} {...{ account, lists }} />
  return { name: account.name, icon: iconOf(lists, account), content }
}

const missing = {
  text: "This account is not there.",
  ...{ href: "/money/accounts", label: "See all accounts" },
}

/** One account, with what became of it and every entry. */
export const AccountScreen = () => (
  <OnePage title="Account" back="/money/accounts" {...{ find, missing }} />
)
