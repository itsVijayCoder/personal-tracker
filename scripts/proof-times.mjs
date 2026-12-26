/**
 * Shows the processor time of each request to the test Worker on a page of this computer, as
 * docs/runbooks/first-test-on-cloudflare.md needs it. Of an event it keeps the route and the times.
 */
import { spawn } from "node:child_process"
import { createServer } from "node:http"
import * as z from "zod"

/** Milliseconds. The limit is Cloudflare's for a free plan, the target is our own. */
const limit = 10
const target = 5

const json = z.string().transform((text, context) => {
  try {
    return /** @type {unknown} */ (JSON.parse(text))
  } catch {
    context.addIssue("not JSON")
    return z.NEVER
  }
})
/** What is kept of an event of `wrangler tail`. The rest names the phone and its address. */
const tailEvent = json.pipe(
  z.object({
    outcome: z.string(),
    cpuTime: z.number().optional(),
    wallTime: z.number().optional(),
    // Each holds what was given to console.log, which for our own lines is one text.
    logs: z.array(z.object({ message: z.array(z.unknown()) })),
  }),
)
const ownLine = z.tuple([json.pipe(z.object({ route: z.string() }))])
/** Written by worker/proof.ts. */
const firstLine = z.tuple([json.pipe(z.object({ first: z.boolean() }))])

/**
 * @typedef {z.infer<typeof tailEvent>} TailEvent
 * @typedef {{ route: string, count: number, middle: number | undefined, highest: number | undefined, first: { count: number, middle: number | undefined }, waited: number | undefined, stopped: number }} Row
 */

/**
 * Wrangler prints each event over many lines, and a pipe cuts them anywhere.
 * @param {(event: TailEvent) => void} onEvent
 */
export function makeReader(onEvent) {
  let line = ""
  let event = ""
  return (/** @type {string} */ part) => {
    const lines = (line + part).split("\n")
    line = lines.pop() ?? ""
    for (const one of lines) {
      if (event === "" && !one.startsWith("{")) continue
      event += one
      if (!one.endsWith("}")) continue
      const { data } = tailEvent.safeParse(event)
      if (data === undefined) continue
      onEvent(data)
      event = ""
    }
  }
}

/** The route as our own log line names it. An address could hold what somebody typed. */
const routeOf = (/** @type {TailEvent} */ { logs }) =>
  logs.flatMap(({ message }) => ownLine.safeParse(message).data?.[0].route ?? [])[0] ?? "unknown"

/** Whether it was the first request of a new copy of the Worker, which has to compile what it runs. */
const isFirst = (/** @type {TailEvent} */ { logs }) =>
  logs.some(({ message }) => firstLine.safeParse(message).data?.[0].first)

/** @param {(number | undefined)[]} values */
const sorted = (values) => values.filter((value) => value !== undefined).sort((a, b) => a - b)
/** @param {number[]} values */
const middleOf = (values) => values[Math.floor(values.length / 2)]

export function makeTimes() {
  /** @type {Map<string, TailEvent[]>} */
  const byRoute = new Map()
  return {
    add: (/** @type {TailEvent} */ event) => {
      const route = routeOf(event)
      byRoute.set(route, [...(byRoute.get(route) ?? []), event])
    },
    /** @returns {Row[]} */
    rows: () =>
      Array.from(byRoute, ([route, events]) => {
        const times = sorted(events.map(({ cpuTime }) => cpuTime))
        const first = events.filter(isFirst)
        return {
          route,
          count: events.length,
          middle: middleOf(times),
          highest: times.at(-1),
          first: {
            count: first.length,
            middle: middleOf(sorted(first.map(({ cpuTime }) => cpuTime))),
          },
          waited: middleOf(sorted(events.map(({ wallTime }) => wallTime))),
          stopped: events.filter(({ outcome }) => outcome === "exceededCpu").length,
        }
      }),
  }
}

/** @param {number | undefined} time */
function writeTime(time) {
  if (time === undefined) return "not sent"
  if (time >= limit) return `<strong>${time}, at the limit</strong>`
  return time > target ? `<strong>${time}, over the target</strong>` : String(time)
}

/** @param {string} text */
const escape = (text) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`)

/** @param {Row[]} rows @param {Date} [last] when the last request came */
export const writePage = (rows, last) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark">
<meta http-equiv="refresh" content="3">
<title>Processor times</title>
<style>
body { font: 16px/1.5 system-ui; margin: 2rem }
th, td { padding: .25rem 1rem .25rem 0; text-align: right; white-space: nowrap }
:is(th, td):first-child { text-align: left }
</style>
<h1>Processor times of the test Worker</h1>
<p>In whole milliseconds. The target is ${target}, and Cloudflare stops a request at ${limit}.</p>
${last === undefined ? "" : `<p>The last request came at ${last.toLocaleTimeString("en-GB")}. If a new one is not counted, start this again: a deployment can cut the connection.</p>`}
<table>
<tr><th>Route<th>Requests<th>Middle<th>Highest<th>After a start<th>Middle of these<th>Middle, with waiting<th>Stopped</tr>
${rows
  .sort((a, b) => (b.highest ?? 0) - (a.highest ?? 0))
  .map(
    ({ route, count, middle, highest, first, waited, stopped }) =>
      `<tr><td>${escape(route)}</td><td>${count}</td><td>${middle ?? "not sent"}</td>` +
      `<td>${writeTime(highest)}</td><td>${first.count}</td><td>${first.middle ?? "–"}</td>` +
      `<td>${waited ?? "not sent"}</td><td>${stopped}</td></tr>`,
  )
  .join("\n")}
</table>
${rows.length === 0 ? "<p>No request yet. Open the app on your phone.</p>" : ""}
${
  rows.some(({ highest }) => highest === undefined)
    ? "<p>Cloudflare did not send the processor time. Read it in its dashboard: Workers &amp; Pages, personal-tracker-proof, Metrics, CPU time.</p>"
    : ""
}
</html>
`

if (import.meta.main) {
  const times = makeTimes()
  /** @type {Date | undefined} */
  let last
  const read = makeReader((event) => {
    last = new Date()
    times.add(event)
  })
  const tail = spawn("wrangler", ["tail", "--env", "proof", "--format", "json"], {
    stdio: ["inherit", "pipe", "inherit"],
  })
  tail.stdout.setEncoding("utf8").on("data", read)

  const server = createServer((_request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8")
    response.end(writePage(times.rows(), last))
  })
  server.listen(0, "127.0.0.1", () => {
    const address = server.address()
    const port = typeof address === "object" ? address?.port : ""
    console.log(`Open http://127.0.0.1:${port} on this computer. Ctrl+C ends it.`)
  })
  tail.on("exit", (code) => {
    server.close()
    server.closeAllConnections()
    process.exitCode = code ?? 0
  })
}
