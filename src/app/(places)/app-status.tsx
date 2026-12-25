"use client"

import { useEffect, useState } from "react"
import { ApiError, call } from "@/client/api"
import { Button } from "@/components/ui/button"
import { healthCheck } from "@/shared/health-check"

type Status = { is: "asking" } | { is: "running" } | { is: "failed"; why: string }

const ask = (): Promise<Status> =>
  call(healthCheck, {}).then(
    () => ({ is: "running" }),
    (error: unknown) => {
      if (error instanceof ApiError) return { is: "failed", why: error.message }
      throw error
    },
  )

/** Says whether the app behind the page answers. */
export function AppStatus() {
  const [status, setStatus] = useState<Status>({ is: "asking" })

  useEffect(() => {
    if (status.is === "asking") void ask().then(setStatus)
  }, [status])

  return (
    <>
      <p role="status">
        {status.is === "asking" && "Asking the app…"}
        {status.is === "running" && "The app is running."}
        {status.is === "failed" && status.why}
      </p>
      {status.is === "failed" && (
        <Button
          className="mt-3"
          onClick={() => {
            setStatus({ is: "asking" })
          }}
        >
          Try again
        </Button>
      )}
    </>
  )
}
