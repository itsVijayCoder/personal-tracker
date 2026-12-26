import { expect, it } from "vitest"
import { agents } from "../../../../tests/fixtures/agents"
import { describeDevice } from "./device"

it.each([
  [agents.safariOnIphone, 5, "phone", "Face ID", "Face ID", "Safari on iPhone"],
  [agents.chromeOnIphone, 5, "phone", "Face ID", "Face ID", "Chrome on iPhone"],
  [agents.chromeOnAndroid, 5, "phone", "fingerprint", "your fingerprint", "Chrome on Android"],
  [
    agents.chromeOnAndroidTablet,
    5,
    "tablet",
    "fingerprint",
    "your fingerprint",
    "Chrome on Android",
  ],
  [agents.safariOnMac, 0, "computer", "Touch ID", "Touch ID", "Safari on Mac"],
  // An iPad says that it is a Mac, and may have either.
  [agents.safariOnMac, 5, "tablet", "passkey", "your passkey", "Safari on iPad"],
  [agents.edgeOnWindows, 0, "computer", "Windows Hello", "Windows Hello", "Edge on Windows"],
  [agents.firefoxOnLinux, 0, "computer", "passkey", "your passkey", "Firefox on Linux"],
  ["", 0, "device", "passkey", "your passkey", "A browser"],
])("names what a device has: %s with %i fingers", (agent, fingers, thing, check, yours, name) => {
  expect(describeDevice(agent, fingers)).toEqual({ thing, check, yours, name })
})
