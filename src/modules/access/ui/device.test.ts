import { expect, it } from "vitest"
import { describeDevice } from "./device"

const agents = {
  iPhone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  "Chrome on an iPhone":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1",
  Android:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  "Android tablet":
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  Mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  Windows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
  Firefox: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
}

it.each([
  [agents.iPhone, 5, "phone", "Face ID", "Face ID", "Safari on iPhone"],
  [agents["Chrome on an iPhone"], 5, "phone", "Face ID", "Face ID", "Chrome on iPhone"],
  [agents.Android, 5, "phone", "fingerprint", "your fingerprint", "Chrome on Android"],
  [agents["Android tablet"], 5, "tablet", "fingerprint", "your fingerprint", "Chrome on Android"],
  [agents.Mac, 0, "computer", "Touch ID", "Touch ID", "Safari on Mac"],
  // An iPad says that it is a Mac, and may have either.
  [agents.Mac, 5, "tablet", "passkey", "your passkey", "Safari on iPad"],
  [agents.Windows, 0, "computer", "Windows Hello", "Windows Hello", "Edge on Windows"],
  [agents.Firefox, 0, "computer", "passkey", "your passkey", "Firefox on Linux"],
  ["", 0, "device", "passkey", "your passkey", "A browser"],
])("names what a device has: %s with %i fingers", (agent, fingers, thing, check, yours, name) => {
  expect(describeDevice(agent, fingers)).toEqual({ thing, check, yours, name })
})
