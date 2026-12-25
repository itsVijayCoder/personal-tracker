import type { ReactNode } from "react"
import { SkyScreen } from "./sky-screen"

interface FirstRunProps {
  /** Which step this is, and how many there are. Left out when it stands alone, as in Settings. */
  step?: { now: number; of: number }
  title: string
  note?: ReactNode
  children?: ReactNode
  foot: ReactNode
}

/** One question of the first run: what it asks, its answer, and one button to go on. */
export function FirstRun({ step, ...screen }: FirstRunProps) {
  return <SkyScreen column {...(step && { above: `Step ${step.now} of ${step.of}` })} {...screen} />
}
