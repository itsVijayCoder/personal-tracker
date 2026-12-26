import { defineConfig, devices } from "@playwright/test"
import { mkdtempSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fixedNow, timeZone } from "./tests/helpers/clock"
import { madeUpSecrets } from "./tests/helpers/secrets.mjs"

const freePort = () =>
  new Promise<string>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" ? address?.port : undefined
      server.close(() => {
        resolve(String(port))
      })
    })
  })

// Each worker process reads this file again and must find what the first one chose.
const port = (process.env.E2E_PORT ??= await freePort())
const appPort = (process.env.E2E_APP_PORT ??= await freePort())
const galleryPort = (process.env.E2E_GALLERY_PORT ??= await freePort())
const state = (process.env.E2E_STATE ??= mkdtempSync(join(tmpdir(), "tracker-e2e-")))
// By this name, because a browser makes no passkey for an address of numbers.
const baseURL = `http://localhost:${port}`

process.env.E2E_FRONT = `http://127.0.0.1:${port}`

const chrome = devices["Desktop Chrome"]
const ofTheGallery = "gallery.spec.ts"
const serve = `wrangler dev --ip 127.0.0.1 --inspector-port 0`

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: true,
  // All tests share one app and one database, which is emptied before each of them.
  workers: 1,
  reporter: "list",
  use: { baseURL, timezoneId: timeZone, locale: "en-IN", trace: "retain-on-failure" },
  projects: [
    {
      name: "phone",
      testIgnore: ofTheGallery,
      use: { ...chrome, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
    {
      name: "desktop",
      testIgnore: ofTheGallery,
      use: { ...chrome, viewport: { width: 1100, height: 800 } },
    },
    {
      name: "gallery",
      testMatch: ofTheGallery,
      use: { ...chrome, baseURL: `http://127.0.0.1:${galleryPort}` },
    },
  ],
  webServer: [
    {
      command: [
        `wrangler d1 migrations apply DB --local --persist-to ${state} >/dev/null &&`,
        `${serve} --port ${appPort} --persist-to ${state}`,
        `--var ENVIRONMENT:test --var FIXED_NOW:${fixedNow} --var APP_ORIGIN:${baseURL}`,
        // One line for each request (src/server/log.ts). Those that went wrong are shown.
        `| grep --line-buffered '"status":5'`,
      ].join(" "),
      url: `http://127.0.0.1:${appPort}/api/health`,
      stdout: "pipe",
      // Wrangler takes the secrets of the config from here, whatever this computer has in .dev.vars.
      env: madeUpSecrets,
    },
    {
      // The stories come in here, so that a test knows when the app works on nothing.
      command: `node tests/helpers/front.ts ${port} ${appPort}`,
      url: `${baseURL}/api/health`,
    },
    {
      // Any page will do: the gallery is only files.
      command: `${serve} --port ${galleryPort} --persist-to ${state}-gallery --assets out-gallery`,
      url: `http://127.0.0.1:${galleryPort}/gallery`,
      env: madeUpSecrets,
    },
  ],
})
