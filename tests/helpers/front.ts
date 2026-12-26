import { createServer, type IncomingMessage, request, type ServerResponse } from "node:http"

const holdPath = "/-/hold"
const releasePath = "/-/release"

/**
 * Stands in front of the app of the stories and passes every request on, so that something here knows
 * what the app is working on. A page cannot tell: when it goes, the app still finishes what it asked.
 */
export function makeFront(appPort: number) {
  let running = 0
  let isHeld = false
  const waiting: (() => void)[] = []
  const onQuiet: (() => void)[] = []

  const pass = (asked: IncomingMessage, answer: ServerResponse) => {
    running += 1
    const { method, url, headers } = asked
    // A connection of its own for each request, as a kept one can close just when it is used again.
    const sent = request({
      port: appPort,
      host: "127.0.0.1",
      method,
      path: url,
      headers,
      agent: false,
    })
    sent.on("response", (got) => {
      // When nobody listens any more, the app still has to finish.
      const readToTheEnd = () => got.resume()
      if (answer.destroyed) {
        readToTheEnd()
        return
      }
      answer.writeHead(got.statusCode ?? 502, got.rawHeaders)
      got.pipe(answer)
      answer.on("close", readToTheEnd)
    })
    sent.on("error", () => {
      if (!answer.headersSent) answer.writeHead(502)
      answer.end()
    })
    sent.on("close", () => {
      running -= 1
      if (running > 0) return
      for (const tell of onQuiet.splice(0)) tell()
    })
    // A page that goes in the middle of a sentence never ends it.
    asked.on("close", () => {
      if (!asked.complete) sent.destroy()
    })
    asked.pipe(sent)
  }
  const done = (answer: ServerResponse) => () => {
    answer.writeHead(204).end()
  }

  return createServer((asked, answer) => {
    if (asked.url === holdPath) {
      isHeld = true
      if (running === 0) done(answer)()
      else onQuiet.push(done(answer))
    } else if (asked.url === releasePath) {
      isHeld = false
      for (const go of waiting.splice(0)) go()
      done(answer)()
    } else if (isHeld) {
      waiting.push(() => {
        // A page that has gone since never reached the app.
        if (!answer.destroyed) pass(asked, answer)
      })
    } else pass(asked, answer)
  })
}

/** Runs something while the app works on nothing. What a page asks meanwhile waits. */
export async function whileQuiet<T>(front: string, run: () => T): Promise<T> {
  const tell = async (path: string) => {
    const { ok } = await fetch(front + path, { method: "POST" })
    if (!ok) throw new Error(`The front did not answer to ${path}.`)
  }
  await tell(holdPath)
  try {
    return run()
  } finally {
    await tell(releasePath)
  }
}

if (import.meta.main) {
  const [, , port, appPort] = process.argv
  makeFront(Number(appPort)).listen(Number(port), "127.0.0.1")
}
