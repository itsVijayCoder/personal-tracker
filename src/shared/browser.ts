const browsers = [
  ["Edge", /Edg/],
  ["Firefox", /Firefox|FxiOS/],
  ["Chrome", /Chrome|CriOS/],
  ["Safari", /Safari/],
] as const

const systems = [
  ["iPhone", /iPhone/],
  ["iPad", /iPad/],
  ["Android", /Android/],
  ["Mac", /Macintosh/],
  ["Windows", /Windows/],
  ["Linux", /Linux/],
] as const

type Name<Known extends readonly (readonly [string, RegExp])[]> = Known[number][0] | null

/** Which browser it is and where, from what it says about itself. Null is one that nobody knows. */
export function readBrowser(
  agent: string,
  fingers: number,
): { browser: Name<typeof browsers>; system: Name<typeof systems> } {
  const browser = browsers.find(([, pattern]) => pattern.test(agent))?.[0] ?? null
  const system = systems.find(([, pattern]) => pattern.test(agent))?.[0] ?? null
  // An iPad says that it is a Mac. No Mac has a screen that feels two fingers.
  return { browser, system: system === "Mac" && fingers > 1 ? "iPad" : system }
}
