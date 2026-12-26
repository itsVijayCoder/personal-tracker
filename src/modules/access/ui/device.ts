import { readBrowser } from "@/shared/browser"

export interface DeviceWords {
  /** What it is, as in "on this phone". */
  thing: "phone" | "tablet" | "computer" | "device"
  /** What unlocks it, as in "Unlock with Face ID". */
  check: string
  /** The same in the middle of a sentence. */
  yours: string
  /** Its name in the lists of devices and passkeys. */
  name: string
}

/**
 * Words for the device in front of somebody. A browser does not say which sensor there is, so where
 * a system has more than one kind the word is "passkey".
 */
export function describeDevice(agent: string, fingers: number): DeviceWords {
  const { browser, system } = readBrowser(agent, fingers)
  const name = browser ?? "A browser"
  const words = (thing: DeviceWords["thing"], check?: string, yours = check) => ({
    thing,
    check: check ?? "passkey",
    yours: yours ?? "your passkey",
    name: system === null ? name : `${name} on ${system}`,
  })
  switch (system) {
    case "iPhone":
      return words("phone", "Face ID")
    case "iPad":
      return words("tablet")
    case "Android":
      return words(/Mobile/.test(agent) ? "phone" : "tablet", "fingerprint", "your fingerprint")
    case "Mac":
      return words("computer", "Touch ID")
    case "Windows":
      return words("computer", "Windows Hello")
    case "Linux":
      return words("computer")
    case null:
      return words("device")
  }
}

export const thisDevice = (): DeviceWords =>
  describeDevice(navigator.userAgent, navigator.maxTouchPoints)
