import type { Page } from "@playwright/test"

/** A finger on the page. It takes 16 ms for each step and rests before it is lifted. */
export async function swipe(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy = 0,
): Promise<void> {
  const session = await page.context().newCDPSession(page)
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", part?: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: part === undefined ? [] : [{ x: from.x + dx * part, y: from.y + dy * part }],
    })
  await touch("touchStart", 0)
  for (let step = 1; step <= 10; step++) {
    await touch("touchMove", step / 10)
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(100)
  await touch("touchEnd")
  await session.detach()
}
