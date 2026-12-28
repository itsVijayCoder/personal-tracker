import { useEffect, useState } from "react"
import { beforeEach, describe, expect, it } from "vitest"
import { cdp, page, userEvent } from "vitest/browser"
import { device, show, within } from "../../../tests/helpers/show"
import { DecisionStack } from "./decision-stack"
import type { Question, Side } from "./swipe-card"

const question = (key: string, asks: Partial<Record<Side, true>> = {}): Question => ({
  ...{ key, area: "money", title: `Question ${key}`, text: `About ${key}` },
  yes: { label: `Yes ${key}`, asks: asks.yes ?? false },
  no: { label: `No ${key}`, asks: asks.no ?? false },
})

let answers: [string, Side][]
let setQuestions: (questions: readonly Question[]) => void

/** Keeps the questions as Home does: an answered one is gone at once, unless it asks for more. */
function Stack({ given }: { given: readonly Question[] }) {
  const [questions, set] = useState(given)
  useEffect(() => {
    setQuestions = set
  }, [])
  return (
    <DecisionStack
      title="Decisions"
      questions={questions}
      onAnswer={(key, side) => {
        answers.push([key, side])
        if (questions.find((one) => one.key === key)?.[side].asks !== true) {
          set((all) => all.filter((one) => one.key !== key))
        }
      }}
    />
  )
}

beforeEach(() => {
  answers = []
})

const top = () => page.getByRole("article")
const title = () => page.getByRole("heading").element().textContent
const button = (name: string) => page.getByRole("button", { name })
const placeOf = (element: Element) => element.getBoundingClientRect().x

type Point = readonly [x: number, y: number]
type Touch = "touchStart" | "touchMove" | "touchEnd" | "touchCancel"
/** At a time that the test says, in seconds, or else whenever the computer gets to it. */
const touch = (type: Touch, point?: Point, timestamp?: number) => {
  // The page of a test stands in a frame of the browser.
  const frame = window.frameElement?.getBoundingClientRect()
  const touchPoints = point
    ? [{ x: point[0] + (frame?.x ?? 0), y: point[1] + (frame?.y ?? 0) }]
    : []
  const at = timestamp === undefined ? {} : { timestamp }
  return cdp().send("Input.dispatchTouchEvent", { type, touchPoints, ...at })
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Drags the card with a finger. It rests before it is let go, unless it is flung. */
async function drag(
  dx: number,
  { dy = 0, isFlung = false, isCancelled = false } = {},
  steps = 5,
): Promise<void> {
  const box = top().element().getBoundingClientRect()
  const [x, y] = [box.x + box.width / 2, box.y + 60]
  // A busy computer sends them later, and a finger that was fast would seem to have rested.
  const start = (performance.timeOrigin + performance.now()) / 1000
  const after = (step: number) => start + step * 0.016
  await touch("touchStart", [x, y], after(0))
  for (let step = 1; step <= steps; step++) {
    await touch("touchMove", [x + (dx * step) / steps, y + (dy * step) / steps], after(step))
  }
  const last = after(steps + 1) + (isFlung ? 0 : 0.12)
  await touch(isCancelled ? "touchCancel" : "touchEnd", undefined, last)
}

describe("a swipe", () => {
  it("to the right takes the white answer, to the left the dark one", async () => {
    show(<Stack given={[question("a"), question("b"), question("c")]} />)
    await drag(150)
    await expect.poll(title).toBe("Question b")
    await drag(-150)
    await expect.poll(title).toBe("Question c")
    expect(answers).toEqual([
      ["a", "yes"],
      ["b", "no"],
    ])
  })

  it("that is too short answers nothing, and the card goes back", async () => {
    show(<Stack given={[question("a"), question("b")]} />)
    const at = placeOf(top().element())
    await drag(100)
    expect(answers).toEqual([])
    await expect.poll(() => Math.abs(placeOf(top().element()) - at)).toBeLessThan(1)
    expect(title()).toBe("Question a")
  })

  it("that is short and fast counts too", async () => {
    show(<Stack given={[question("a"), question("b")]} />)
    await drag(80, { isFlung: true }, 3)
    await expect.poll(() => answers).toEqual([["a", "yes"]])
  })

  it("says what it would mean, and lets the next card rise", async () => {
    show(<Stack given={[question("a"), question("b")]} />)
    const card = top().element()
    const box = card.getBoundingClientRect()
    const [x, y] = [box.x + 40, box.y + 60]
    const [yes, no] = [within(card, "[data-side=yes]"), within(card, "[data-side=no]")]
    const next = within(document.body, "[data-slot=swipe-card][inert]")
    const low = next.getBoundingClientRect().bottom
    await touch("touchStart", [x, y])
    await touch("touchMove", [x + 30, y])
    await touch("touchMove", [x + 60, y])
    await expect.poll(() => Number(yes.style.opacity)).toBeCloseTo(0.5, 1)
    expect(no.style.opacity).toBe("0")
    expect(next.getBoundingClientRect().bottom).toBeLessThan(low - 4)
    await touch("touchMove", [x - 60, y])
    await expect.poll(() => Number(no.style.opacity)).toBeCloseTo(0.5, 1)
    expect(yes.style.opacity).toBe("0")
    await touch("touchMove", [x, y])
    await wait(120)
    await touch("touchEnd")
    expect(answers).toEqual([])
  })

  it("that starts up or down is about the page, also when it turns sideways later", async () => {
    show(<Stack given={[question("a"), question("b")]} />)
    const box = top().element().getBoundingClientRect()
    const [x, y] = [box.x + 40, box.y + 60]
    await touch("touchStart", [x, y])
    await touch("touchMove", [x + 2, y + 20])
    await touch("touchMove", [x + 100, y + 30])
    await touch("touchMove", [x + 200, y + 30])
    await touch("touchEnd")
    await wait(50)
    expect(answers).toEqual([])
  })

  it("that the browser takes over answers nothing", async () => {
    show(<Stack given={[question("a"), question("b")]} />)
    await drag(200, { isCancelled: true })
    await wait(50)
    expect(answers).toEqual([])
  })

  it("that starts on a button presses nothing", async () => {
    show(<Stack given={[question("a"), question("b"), question("c")]} />)
    const box = button("No a").element().getBoundingClientRect()
    const [x, y] = [box.x + 20, box.y + 20]
    await touch("touchStart", [x, y])
    for (const dx of [40, 90, 150]) await touch("touchMove", [x + dx, y])
    await wait(120)
    await touch("touchEnd")
    await wait(100)
    expect(answers).toEqual([["a", "yes"]])
  })

  it("on a card that was answered elsewhere meanwhile answers nothing", async () => {
    show(<Stack given={[question("a"), question("b")]} />)
    const box = top().element().getBoundingClientRect()
    const [x, y] = [box.x + 40, box.y + 60]
    await touch("touchStart", [x, y])
    await touch("touchMove", [x + 90, y])
    setQuestions([question("b")])
    await expect.poll(title).toBe("Question b")
    await touch("touchMove", [x + 180, y])
    await wait(120)
    await touch("touchEnd")
    await wait(50)
    expect(answers).toEqual([])
  })
})

describe("buttons and keys", () => {
  it("do what swipes do, and the next card has the focus", async () => {
    show(<Stack given={[question("a"), question("b"), question("c")]} />)
    await userEvent.click(button("Yes a"))
    expect(answers).toEqual([["a", "yes"]])
    await expect.element(button("Yes b")).toHaveFocus()
    await userEvent.keyboard("{ArrowLeft}")
    await expect.element(button("No c")).toHaveFocus()
    await userEvent.keyboard("{ArrowRight}")
    expect(answers).toEqual([
      ["a", "yes"],
      ["b", "no"],
      ["c", "yes"],
    ])
    await expect.element(page.getByText("Nothing needs you")).toBeVisible()
    expect(document.activeElement?.textContent).toContain("Nothing needs you")
  })

  it("two in a second both count", async () => {
    show(<Stack given={[question("a"), question("b"), question("c")]} />)
    within(document.body, "[data-slot=swipe-card] [data-answer=yes]").click()
    await expect.poll(title).toBe("Question b")
    within(document.body, "[data-slot=swipe-card] [data-answer=no]").click()
    expect(answers).toEqual([
      ["a", "yes"],
      ["b", "no"],
    ])
  })
})

it("goes back to its place when a sheet asks for more", async () => {
  show(<Stack given={[question("a", { yes: true }), question("b")]} />)
  const at = placeOf(top().element())
  await drag(200)
  expect(answers).toEqual([["a", "yes"]])
  await expect.poll(() => Math.abs(placeOf(top().element()) - at)).toBeLessThan(1)
  expect(title()).toBe("Question a")
})

it("comes back from the side that it left to", async () => {
  const both = [question("a"), question("b")]
  show(<Stack given={both} />)
  for (const [side, sign] of [
    ["No a", -1],
    ["Yes a", 1],
  ] as const) {
    const at = placeOf(top().element())
    await userEvent.click(button(side))
    await expect.poll(title).toBe("Question b")
    await expect.poll(() => document.querySelectorAll("article")).toHaveLength(1)
    setQuestions(both)
    await expect.poll(title).toBe("Question a")
    expect(Math.sign(placeOf(top().element()) - at)).toBe(sign)
    await expect.poll(() => Math.abs(placeOf(top().element()) - at)).toBeLessThan(1)
  }
})

it("shows three cards at most, and says how many there are", async () => {
  show(<Stack given={["a", "b", "c", "d", "e"].map((key) => question(key))} />)
  expect(document.querySelectorAll("article")).toHaveLength(3)
  await expect.element(page.getByText("5 decisions")).toBeVisible()
  // Only the first one can be reached.
  expect(page.getByRole("button").elements()).toHaveLength(2)
})

it("stands still for whoever asked for calm", async () => {
  await device({ "prefers-reduced-motion": "reduce" })
  show(<Stack given={[question("a"), question("b")]} />)
  await userEvent.click(button("Yes a"))
  expect(document.querySelectorAll("article")).toHaveLength(1)
  expect(title()).toBe("Question b")
})
