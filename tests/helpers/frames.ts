import type { Page } from "@playwright/test"

interface TraceEvent {
  name: string
  ph: string
  pid: number
  tid: number
  dur?: number
  args?: { name?: string }
}

/**
 * The longest work for one frame, in ms, while something happens on a processor that is slowed. It
 * is the time of the thread that draws the page, so that it says the same on a screen of any speed.
 */
export async function longestWork(
  page: Page,
  { slowedBy, act }: { slowedBy: number; act: () => Promise<void> },
): Promise<number> {
  const browser = page.context().browser()
  if (browser === null) throw new Error("no browser to record")
  const session = await page.context().newCDPSession(page)
  await session.send("Emulation.setCPUThrottlingRate", { rate: slowedBy })
  await browser.startTracing(page, {
    categories: ["disabled-by-default-devtools.timeline", "devtools.timeline", "__metadata"],
  })
  await act()
  const trace = await browser.stopTracing()
  await session.send("Emulation.setCPUThrottlingRate", { rate: 1 })
  await session.detach()
  const { traceEvents } = JSON.parse(trace.toString()) as { traceEvents: TraceEvent[] }
  const drawing = new Set(
    traceEvents
      .filter(({ name, args }) => name === "thread_name" && args?.name === "CrRendererMain")
      .map(({ pid, tid }) => `${String(pid)} ${String(tid)}`),
  )
  const work = traceEvents.filter(
    ({ name, ph, pid, tid }) =>
      name === "RunTask" && ph === "X" && drawing.has(`${String(pid)} ${String(tid)}`),
  )
  if (work.length === 0) throw new Error("nothing was recorded")
  return Math.max(...work.map(({ dur = 0 }) => dur / 1000))
}
