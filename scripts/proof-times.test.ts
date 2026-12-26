import { expect, it } from "vitest"
import { makeReader, makeTimes, writePage } from "./proof-times.mjs"

const line = (route: string) => JSON.stringify({ route, status: 200, reference: "x", ms: 3 })
const event = (
  cpuTime: number | undefined,
  { route = "POST /api/access/pin", first = false } = {},
) => ({
  outcome: "ok",
  ...(cpuTime !== undefined && { cpuTime }),
  wallTime: 20,
  logs: [{ message: [line(route)] }, { message: [JSON.stringify({ first })] }],
  event: { request: { url: "https://app.test/api/access/pin", headers: { "x-ip": "192.0.2.1" } } },
})

it("finds the events in what Wrangler prints, however it is cut, and keeps nothing of the request", () => {
  const found: unknown[] = []
  const read = makeReader((one) => found.push(one))
  const printed = `Connected\n${JSON.stringify(event(2), null, 2)}\n${JSON.stringify(event(3))}\n`
  for (const part of printed.match(/[^]{1,7}/g) ?? []) read(part)
  const { outcome, wallTime, logs } = event(2)
  expect(found).toEqual([2, 3].map((cpuTime) => ({ outcome, cpuTime, wallTime, logs })))
})

const none = { count: 0, middle: undefined }

it("counts by route, with the middle and the highest time", () => {
  const times = makeTimes()
  for (const cpuTime of [2, 9, 3]) times.add(event(cpuTime))
  times.add(event(1, { route: "scheduled" }))
  expect(times.rows()).toEqual([
    {
      route: "POST /api/access/pin",
      count: 3,
      middle: 3,
      highest: 9,
      waited: 20,
      stopped: 0,
      first: none,
    },
    { route: "scheduled", count: 1, middle: 1, highest: 1, waited: 20, stopped: 0, first: none },
  ])
})

it("tells the first requests of a new copy of the Worker from the others", () => {
  const times = makeTimes()
  for (const cpuTime of [12, 8, 9]) times.add(event(cpuTime, { first: true }))
  for (const cpuTime of [2, 3, 2, 2]) times.add(event(cpuTime))
  expect(times.rows()).toMatchObject([{ count: 7, middle: 3, first: { count: 3, middle: 9 } }])
  expect(writePage(times.rows())).toMatch(/<td>7<\/td><td>3<\/td>.*<td>3<\/td><td>9<\/td>/)
})

it("says when the last request came, so that a lost connection is seen", () => {
  expect(writePage([], new Date(2026, 11, 26, 19, 5, 9))).toContain("came at 19:05:09")
})

it("counts requests that Cloudflare stopped for taking too long", () => {
  const times = makeTimes()
  times.add({ outcome: "exceededCpu", cpuTime: 10, wallTime: 12, logs: [] })
  expect(times.rows()).toMatchObject([{ route: "unknown", highest: 10, stopped: 1 }])
})

it("marks what is over the target and what reaches the limit", () => {
  const times = makeTimes()
  times.add(event(5, { route: "GET /within" }))
  times.add(event(6, { route: "GET /over" }))
  times.add(event(10, { route: "GET /limit" }))
  const page = writePage(times.rows())
  expect(page).toMatch(/GET \/within.*?<td>5<\/td>/)
  expect(page).toMatch(/GET \/over.*?6, over the target/)
  expect(page).toMatch(/GET \/limit.*?10, at the limit/)
})

it("says so when Cloudflare does not send the time, and shows no zero for it", () => {
  const times = makeTimes()
  times.add(event(undefined))
  expect(times.rows()).toMatchObject([{ middle: undefined, highest: undefined }])
  const page = writePage(times.rows())
  expect(page).toContain("not sent")
  expect(page).toContain("Metrics")
})

it("shows nothing of a request but its route", () => {
  const times = makeTimes()
  times.add(event(2, { route: "<b>GET</b>" }))
  const page = writePage(times.rows())
  expect(page).not.toContain("192.0.2.1")
  expect(page).toContain("&#60;b&#62;GET")
})
