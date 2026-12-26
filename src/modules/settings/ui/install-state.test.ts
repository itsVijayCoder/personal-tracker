import { expect, it } from "vitest"
import { agents } from "../../../../tests/fixtures/agents"
import { type InstallState, installState, type SeenHere } from "./install-state"

const chrome = ["Chromium", "Google Chrome"]
const seen = (agent: keyof typeof agents, more: Partial<SeenHere> = {}): SeenHere => ({
  agent: agents[agent],
  fingers: 0,
  brands: [],
  ownWindow: false,
  heard: "nothing",
  ...more,
})

it.each<[keyof typeof agents, Partial<SeenHere>, InstallState]>([
  // It opened as the installed app, whatever else may be true.
  ["safariOnIphone", { fingers: 5, ownWindow: true }, "running"],
  ["safariOnMac", { fingers: 5, ownWindow: true }, "running"],
  ["safariOnMac", { ownWindow: true }, "running"],
  ["chromeOnAndroid", { fingers: 5, brands: chrome, ownWindow: true }, "running"],
  ["chromeOnMac", { brands: chrome, ownWindow: true, heard: "installed" }, "running"],
  ["firefoxOnAndroid", { fingers: 5, ownWindow: true }, "running"],
  ["firefoxOnWindows", { ownWindow: true }, "running"],

  // The browser said so itself.
  ["chromeOnMac", { brands: chrome, heard: "offered" }, "offered"],
  ["edgeOnWindows", { heard: "asking" }, "asking"],
  ["chromeOnAndroid", { brands: chrome, heard: "refused" }, "refused"],
  ["samsungOnAndroid", { heard: "installed" }, "installed"],

  // iPhone and iPad
  ["safariOnIphone", { fingers: 5 }, "home-screen"],
  ["chromeOnIphone", { fingers: 5 }, "home-screen"],
  ["edgeOnIphone", { fingers: 5 }, "home-screen"],
  ["firefoxOnIphone", { fingers: 5 }, "home-screen"],
  ["safariOnIpad", { fingers: 5 }, "home-screen"],
  ["safariOnMac", { fingers: 5 }, "home-screen"], // what an iPad says
  ["insideAnIphoneApp", { fingers: 5 }, "cannot"],
  ["searchAppOnIphone", { fingers: 5 }, "cannot"],

  // Mac
  ["safariOnMac", {}, "dock"],
  ["insideAMacApp", {}, "cannot"],

  // Built on Chromium, and nothing offered
  ["chromeOnMac", { brands: chrome }, "menu-of-chrome"],
  ["chromeOnAndroid", { fingers: 5, brands: chrome }, "menu-of-chrome"],
  ["chromeOnMac", { brands: ["Chromium", "Brave"] }, "not-offered"],
  ["edgeOnWindows", { brands: ["Chromium", "Microsoft Edge"] }, "not-offered"],
  ["samsungOnAndroid", { fingers: 5 }, "not-offered"],
  ["insideAnAndroidApp", { fingers: 5 }, "cannot"],

  // Firefox
  ["firefoxOnAndroid", { fingers: 5 }, "menu-of-firefox-on-android"],
  ["firefoxOnWindows", {}, "address-bar-of-firefox"],
  ["olderFirefoxOnWindows", {}, "cannot"],
  ["firefoxOnMac", {}, "cannot"],
  ["firefoxOnLinux", {}, "cannot"],
])("%s with %o is %s", (agent, more, state) => {
  expect(installState(seen(agent, more))).toBe(state)
})

it("sends somebody with an unknown browser to one that can", () => {
  expect(installState({ ...seen("safariOnMac"), agent: "" })).toBe("cannot")
})
