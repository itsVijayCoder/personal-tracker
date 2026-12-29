import { describe, expect, it } from "vitest"
import { cancelledText } from "./cancelled"

const today = "2026-12-29"
const said = (due: typeof today | "2027-01-29", trialEnds: typeof today | null = null) =>
  cancelledText({ item: { name: "Films", trialEnds }, next: { due } }, today)

describe("what is said when a subscription is cancelled", () => {
  it("names the provider, who does not know yet", () => {
    expect(said("2027-01-29")).toBe("Films ended here. Cancel it with the provider too")
  })

  it("says that a charge which is due stays, but not on the last day of a trial", () => {
    expect(said(today)).toBe("Films ends after what is due. Cancel it with the provider too")
    expect(said(today, today)).toBe("Films ended here. Cancel it with the provider too")
  })
})
