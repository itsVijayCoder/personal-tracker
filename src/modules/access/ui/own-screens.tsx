"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useNotice } from "@/client/stores/notice"
import { goBack, pagesBefore } from "@/components/patterns/pages-before"
import { buttonVariants } from "@/components/ui/button"
import { ChoosePin } from "./choose-pin"
import { SaveCodes } from "./save-codes"

/* Two steps of set-up, opened again from Settings. */

const home = "/settings/privacy"

const back = (
  <Link
    href={home}
    onClick={goBack}
    className={buttonVariants({ variant: "ghost", className: "mt-1.5" })}
  >
    Back
  </Link>
)

function useLeave(message: string) {
  const router = useRouter()
  return () => {
    useNotice.setState({ notice: { kind: "stored", message, onUndo: null } })
    if (pagesBefore() > 0) window.history.back()
    else router.replace(home)
  }
}

export function ChangePinScreen() {
  return <ChoosePin other={back} onDone={useLeave("MPIN changed")} />
}

export function NewCodesScreen() {
  return <SaveCodes other={back} onDone={useLeave("New recovery codes saved")} />
}
