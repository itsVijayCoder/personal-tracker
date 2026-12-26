import { expect, it } from "vitest"
import { agents } from "../../tests/fixtures/agents"
import { readBrowser } from "./browser"

it.each([
  [agents.safariOnIphone, 5, "Safari", "iPhone"],
  [agents.chromeOnIphone, 5, "Chrome", "iPhone"],
  [agents.edgeOnIphone, 5, "Edge", "iPhone"],
  [agents.firefoxOnIphone, 5, "Firefox", "iPhone"],
  [agents.safariOnMac, 0, "Safari", "Mac"],
  // An iPad says that it is a Mac, unless somebody asked for the page of a phone.
  [agents.safariOnMac, 5, "Safari", "iPad"],
  [agents.safariOnIpad, 5, "Safari", "iPad"],
  // Some computers can be touched as well.
  [agents.edgeOnWindows, 10, "Edge", "Windows"],
  [agents.chromeOnAndroid, 5, "Chrome", "Android"],
  [agents.firefoxOnLinux, 0, "Firefox", "Linux"],
  ["", 0, null, null],
])("reads %s with %i fingers", (agent, fingers, browser, system) => {
  expect(readBrowser(agent, fingers)).toEqual({ browser, system })
})
