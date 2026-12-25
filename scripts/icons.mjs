/**
 * Draws the icon of the app: the horizon of the home page, in the colours of the day.
 *
 * `node scripts/icons.mjs` writes the drawing and its pictures again after a colour has changed.
 */
import { writeFileSync } from "node:fs"
import { chromium } from "@playwright/test"
import { token } from "./tokens.mjs"

/** @param {string} name */
const colour = (name) => token(name, { theme: "day" })

const line =
  "M0 304H246Q264 304 264 286V178Q264 160 282 160H318Q336 160 336 178V210Q336 228 354 228H414Q432 228 432 240T444 252H512"

/** Fills the square, for a phone that cuts its own shape, with what matters in the middle. */
export const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <linearGradient id="sky" x2="0" y2="1">
    <stop stop-color="${colour("sky-top")}"/>
    <stop offset="1" stop-color="${colour("sky-bottom")}"/>
  </linearGradient>
  <path fill="url(#sky)" d="M0 0H512V512H0z"/>
  <path fill="${colour("background")}" d="${line}V512H0z"/>
  <g fill="none" stroke="${colour("foreground")}" stroke-width="20" stroke-linejoin="round">
    <path d="${line}"/>
    <path stroke-width="12" d="M160 304V424"/>
  </g>
  <circle cx="160" cy="304" r="50" fill="${colour("foreground")}" stroke="${colour("background")}" stroke-width="16"/>
</svg>
`

export const pictures = [
  { file: "public/icon-192.png", size: 192 },
  { file: "public/icon-512.png", size: 512 },
  { file: "src/app/apple-icon.png", size: 180 },
]

if (import.meta.main) {
  writeFileSync("src/app/icon.svg", drawing)
  const browser = await chromium.launch()
  for (const { file, size } of pictures) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    await page.setContent(`<style>body{margin:0}svg{display:block}</style>${drawing}`)
    await page.screenshot({ path: file })
  }
  await browser.close()
}
