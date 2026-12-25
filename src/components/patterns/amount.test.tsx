import { afterEach, describe, expect, it } from "vitest"
import { page } from "vitest/browser"
import { rupees } from "@/shared/money"
import { show, within } from "../../../tests/helpers/show"
import { setPreferences } from "../preferences/preferences"
import { Amount, type AmountProps } from "./amount"

type Props = Required<AmountProps>

afterEach(() => {
  setPreferences({ sign: "₹", grouping: "indian", hidden: false })
})

/** What is drawn, and the element that draws it. */
function drawn(props: AmountProps) {
  show(
    <p data-testid="amount">
      <Amount {...props} />
    </p>,
  )
  const element = within(page.getByTestId("amount").element(), "span")
  return { text: element.textContent, element }
}

describe("sign", () => {
  it.each<[number, Props["tone"], Props["sign"], string]>([
    [1500, "plain", "auto", "₹1,500"],
    [-1500, "plain", "auto", "−₹1,500"],
    [1500, "plain", "always", "+₹1,500"],
    [-1500, "plain", "always", "−₹1,500"],
    [-1500, "plain", "never", "₹1,500"],
    // Money that came in says so. In a list of what was spent, a minus on each row would be noise.
    [1500, "in", "auto", "+₹1,500"],
    [1500, "in", "never", "₹1,500"],
    [1500, "out", "auto", "₹1,500"],
    [1500, "out", "always", "−₹1,500"],
    [-1500, "out", "always", "−₹1,500"],
    [1500, "moved", "auto", "₹1,500"],
    [0, "plain", "always", "₹0"],
    [0, "in", "auto", "₹0"],
  ])("%d, %s, %s", (value, tone, sign, text) => {
    expect(drawn({ value: rupees(value), tone, sign }).text).toBe(text)
  })
})

it("is written the way the owner chose", () => {
  setPreferences({ sign: "Rs", grouping: "western" })
  expect(drawn({ value: rupees(700_000.5) }).text).toBe("Rs700,000.50")
  setPreferences({ sign: "" })
  expect(drawn({ value: rupees(-7) }).text).toBe("−7")
})

describe("size", () => {
  it.each<[Props["size"], string, string]>([
    ["figure", "54px", "640"],
    ["title", "32px", "640"],
    ["row", "15px", "560"],
    ["note", "13px", "400"],
  ])("%s", (size, fontSize, fontWeight) => {
    const { element } = drawn({ value: rupees(7433), size })
    expect(getComputedStyle(element)).toMatchObject({ fontSize, fontWeight })
  })

  it("sets the sign of a figure at 70% in the font of the device", () => {
    const { element } = drawn({ value: rupees(7433), size: "figure" })
    const sign = getComputedStyle(within(element, "span"))
    expect(parseFloat(sign.fontSize)).toBeCloseTo(54 * 0.7)
    expect(sign.fontFamily).not.toContain("hanken")
  })

  it.each(["figure", "title", "row", "note"] as const)(
    "%s keeps twelve digits on one line of a narrow phone",
    async (size) => {
      await page.viewport(360, 640)
      const { element } = drawn({ value: rupees(-9_999_999_999.99), size })
      const { width, height } = element.getBoundingClientRect()
      expect(width).toBeLessThanOrEqual(320)
      expect(height).toBeLessThan(2 * parseFloat(getComputedStyle(element).fontSize))
      await page.viewport(390, 844)
    },
  )
})

describe("tone", () => {
  const colour = (tone: Props["tone"]) =>
    getComputedStyle(drawn({ value: 100, tone }).element).color

  it("quietens what only moved, and what matters less", () => {
    const plain = colour("plain")
    expect(colour("in")).toBe(plain)
    expect(colour("out")).toBe(plain)
    expect(colour("moved")).not.toBe(plain)
    expect(colour("muted")).toBe(colour("moved"))
  })
})

describe("hidden", () => {
  it.each(["figure", "row"] as const)("a %s does not show how large the sum is", (size) => {
    setPreferences({ hidden: true })
    const small = drawn({ value: rupees(7), size })
    const { width } = small.element.getBoundingClientRect()
    const html = small.element.outerHTML
    for (const value of [700_000, -700_000, 0]) {
      const other = drawn({ value: rupees(value), size, sign: "always" })
      expect(other.element.outerHTML).toBe(html)
      expect(other.element.getBoundingClientRect().width).toBe(width)
    }
  })

  it("says hidden to a screen reader, and shows dots", () => {
    setPreferences({ hidden: true })
    const { element } = drawn({ value: rupees(7) })
    expect(within(element, "[aria-hidden=true]").textContent).toBe("₹••••")
    const heard = [...element.childNodes].filter(
      (node) => !(node instanceof Element && node.ariaHidden === "true"),
    )
    expect(heard.map((node) => node.textContent).join("")).toBe("hidden")
  })

  it("keeps the direction that the kind of entry already tells", () => {
    setPreferences({ hidden: true })
    expect(drawn({ value: rupees(7), tone: "in" }).text).toContain("+₹••••")
    expect(drawn({ value: rupees(7), tone: "out", sign: "always" }).text).toContain("−₹••••")
  })
})
