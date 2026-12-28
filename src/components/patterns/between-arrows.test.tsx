import { expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { BetweenArrows } from "./between-arrows"
import { SkyFigure } from "./sky-figure"

const button = (name: string) => page.getByRole("button", { name, exact: true })

it("goes both ways, and says what stands between", async () => {
  const [before, after] = [vi.fn(), vi.fn()]
  show(
    <BetweenArrows
      before={{ label: "Month before", onPress: before }}
      after={{ label: "Month after", onPress: after }}
    >
      Spent in November
    </BetweenArrows>,
  )
  await expect.element(page.getByRole("status")).toHaveTextContent("Spent in November")
  await userEvent.click(button("Month before"))
  await userEvent.click(button("Month after"))
  expect([before, after].map(({ mock }) => mock.calls.length)).toEqual([1, 1])
})

it("keeps the focus on an arrow that leads no further", async () => {
  const after = vi.fn()
  const draw = (isLast: boolean) => {
    show(
      <BetweenArrows
        before={{ label: "Month before", onPress: () => undefined }}
        after={{ label: "Month after", onPress: isLast ? null : after }}
      >
        Spent this month
      </BetweenArrows>,
    )
  }
  draw(false)
  await userEvent.click(button("Month after"))
  draw(true)
  await expect.element(button("Month after")).toHaveFocus()
  await expect.element(button("Month after")).toHaveAttribute("aria-disabled", "true")
  await userEvent.keyboard("{Enter}")
  expect(after).toHaveBeenCalledTimes(1)
})

it("is as high as a line without arrows, so that nothing below it moves", () => {
  show(
    <>
      <SkyFigure above="Friday 25 Dec" value={260_00} isFollowing />
      <SkyFigure
        above={
          <BetweenArrows
            before={{ label: "Month before", onPress: () => undefined }}
            after={{ label: "Month after", onPress: null }}
          >
            Spent this month
          </BetweenArrows>
        }
        value={260_00}
        isFollowing
      />
    </>,
  )
  const [plain, between] = ["Friday 25 Dec", "Spent this month"].map(
    (text) => page.getByText(text).element().closest("p")?.getBoundingClientRect().height,
  )
  expect(between).toBe(plain)
})
