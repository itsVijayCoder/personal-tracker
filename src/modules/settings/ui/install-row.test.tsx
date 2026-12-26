import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { followInstall, useInstallNews } from "@/client/stores/install"
import { agents } from "../../../../tests/fixtures/agents"
import { show } from "../../../../tests/helpers/show"
import { InstallRow } from "./install-row"

followInstall()

const row = page.getByRole("group", { name: "Install app" })
const button = row.getByRole("button")
const sheet = page.getByRole("dialog", { name: "Install app" })

const pretend = (agent: keyof typeof agents, fingers = 0) => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agents[agent])
  vi.spyOn(navigator, "maxTouchPoints", "get").mockReturnValue(fingers)
}
type Outcome = "accepted" | "dismissed"
/** The browser offers it, as Chromium does. `answer` is what somebody then says. */
const offer = () => {
  const { promise, resolve } = Promise.withResolvers<{ outcome: Outcome }>()
  const prompt = vi.fn(() => promise)
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt })
  window.dispatchEvent(event)
  const answer = (outcome: Outcome) => {
    resolve({ outcome })
  }
  return { event, prompt, answer }
}

beforeEach(() => {
  useInstallNews.setState({ heard: "nothing" }, true)
})
afterEach(() => vi.restoreAllMocks())

it("opens the browser's own question, also when it was offered before Settings opened", async () => {
  const { event, prompt, answer } = offer()
  expect(event.defaultPrevented).toBe(true)
  show(<InstallRow />)
  await userEvent.click(button)
  expect(prompt).toHaveBeenCalledOnce()
  await expect.element(row.getByText(/Answer the question/)).toBeVisible()
  answer("accepted")
  await expect.element(row.getByText(/It is installed\./)).toBeVisible()
  expect(button.elements()).toEqual([])
})

it("has no button after a No, until the browser offers it again", async () => {
  show(<InstallRow />)
  const { answer } = offer()
  await userEvent.click(button)
  answer("dismissed")
  await expect.element(row.getByText(/Not installed\./)).toBeVisible()
  expect(button.elements()).toEqual([])
  const second = offer()
  await userEvent.click(button)
  expect(second.prompt).toHaveBeenCalledOnce()
})

it("keeps the next offer that comes before the No is heard", async () => {
  show(<InstallRow />)
  const { answer } = offer()
  await userEvent.click(button)
  offer()
  answer("dismissed")
  await new Promise(requestAnimationFrame)
  await expect.element(button).toBeVisible()
})

it("does not say installed or refused when the browser did not ask", async () => {
  pretend("edgeOnWindows")
  show(<InstallRow />)
  offer().prompt.mockRejectedValue(new DOMException("", "NotAllowedError"))
  await userEvent.click(button)
  await expect.element(row.getByText(/This browser has not offered it\./)).toBeVisible()
  expect(button.elements()).toEqual([])
})

it("hears that it was installed from the browser's menu", async () => {
  show(<InstallRow />)
  offer()
  await expect.element(button).toBeVisible()
  window.dispatchEvent(new Event("appinstalled"))
  await expect.element(row.getByText(/It is installed\./)).toBeVisible()
  expect(button.elements()).toEqual([])
})

it("keeps the place of the keyboard when the button goes", async () => {
  show(<InstallRow />)
  offer()
  await expect.element(button).toBeVisible()
  button.element().focus()
  await userEvent.keyboard("{Enter}")
  await expect.element(row.getByText(/Answer the question/)).toBeVisible()
  await expect.element(row).toHaveFocus()
})

it.each([
  ["an iPhone", "safariOnIphone", 5, ["Tap Share", "Tap Add to Home Screen", "Tap Add"]],
  ["an iPad", "safariOnMac", 5, ["Tap Share", "Tap Add to Home Screen", "Tap Add"]],
  ["a Mac", "safariOnMac", 0, ["Open the File menu", "Choose Add to Dock", "Click Add"]],
] as const)("shows the steps on %s", async (_, agent, fingers, steps) => {
  pretend(agent, fingers)
  show(<InstallRow />)
  button.element().focus()
  await userEvent.keyboard("{Enter}")
  await expect.element(sheet).toBeVisible()
  const items = sheet.getByRole("listitem")
  await expect.element(items.nth(2)).toBeVisible()
  expect(items.elements()).toHaveLength(steps.length)
  for (const [nth, step] of steps.entries()) {
    await expect.element(items.nth(nth).getByText(step, { exact: true })).toBeVisible()
  }
  await expect.element(sheet.getByText(/Your passkey stays valid/)).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(sheet).not.toBeInTheDocument()
  await expect.element(button).toHaveFocus()
})

it.each([
  ["firefoxOnAndroid", /Add app to Home screen/],
  ["firefoxOnWindows", /Add tab to taskbar/],
  ["firefoxOnLinux", /This browser cannot install it/],
  ["insideAnIphoneApp", /This browser cannot install it/],
] as const)("has only words where nothing can be pressed: %s", async (agent, words) => {
  pretend(agent)
  show(<InstallRow />)
  await expect.element(row.getByText(words)).toBeVisible()
  expect(button.elements()).toEqual([])
})

it("says that it is installed in its own window, and follows a tab that turns into one", async () => {
  const media = Object.assign(new EventTarget(), { matches: false })
  const ask = window.matchMedia.bind(window)
  vi.spyOn(window, "matchMedia").mockImplementation((query) =>
    query.includes("standalone") ? (media as unknown as MediaQueryList) : ask(query),
  )
  show(<InstallRow />)
  offer()
  await expect.element(button).toBeVisible()
  media.matches = true
  media.dispatchEvent(new Event("change"))
  await expect.element(row.getByText(/you are using it/)).toBeVisible()
  expect(button.elements()).toEqual([])
})

it("knows the app on the Home Screen of an iPhone that says it in its own way", async () => {
  pretend("safariOnIphone", 5)
  Object.assign(navigator, { standalone: true })
  try {
    show(<InstallRow />)
    await expect.element(row.getByText(/you are using it/)).toBeVisible()
  } finally {
    Reflect.deleteProperty(navigator, "standalone")
  }
})
