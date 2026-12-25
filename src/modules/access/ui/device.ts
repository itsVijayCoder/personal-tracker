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

const browsers = [
  [/Edg/, "Edge"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Chrome|CriOS/, "Chrome"],
  [/Safari/, "Safari"],
] as const

/**
 * Words for the device in front of somebody. A browser does not say which sensor there is, so where
 * a system has more than one kind the word is "passkey".
 */
export function describeDevice(agent: string, fingers: number): DeviceWords {
  const browser = browsers.find(([pattern]) => pattern.test(agent))?.[1] ?? "A browser"
  const words = (thing: DeviceWords["thing"], system: string, check?: string, yours = check) => ({
    thing,
    check: check ?? "passkey",
    yours: yours ?? "your passkey",
    name: `${browser} on ${system}`,
  })
  if (/iPhone/.test(agent)) return words("phone", "iPhone", "Face ID")
  if (/Android/.test(agent)) {
    const thing = /Mobile/.test(agent) ? "phone" : "tablet"
    return words(thing, "Android", "fingerprint", "your fingerprint")
  }
  if (/Macintosh/.test(agent)) {
    return fingers > 1 ? words("tablet", "iPad") : words("computer", "Mac", "Touch ID")
  }
  if (/Windows/.test(agent)) return words("computer", "Windows", "Windows Hello")
  if (/Linux/.test(agent)) return words("computer", "Linux")
  return { ...words("device", ""), name: browser }
}

export const thisDevice = (): DeviceWords =>
  describeDevice(navigator.userAgent, navigator.maxTouchPoints)
