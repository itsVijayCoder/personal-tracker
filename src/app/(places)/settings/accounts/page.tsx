import Link from "next/link"
import { Icon } from "@/components/patterns/icon"
import { PageHeader } from "@/components/patterns/page-header"
import { buttonVariants } from "@/components/ui/button"
import { AccountList } from "@/modules/money/ui"

export default function AccountsPage() {
  return (
    <>
      <PageHeader title="Accounts" back="/settings/money" />
      <AccountList />
      <Link
        href="/settings/types"
        className={buttonVariants({ variant: "secondary", size: "wide", className: "mt-4" })}
      >
        <Icon name="settings" />
        Account types
      </Link>
    </>
  )
}
