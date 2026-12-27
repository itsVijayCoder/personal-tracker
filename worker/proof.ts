import { env } from "cloudflare:workers"
import { makeApp, routes } from "@/server/app"
import { makeContainer, makeStores } from "@/server/container"
import { lookAfterEverything } from "@/server/jobs"
import { log } from "@/server/log"
import { runAhead } from "@/server/run-ahead"

const stores = makeStores(env)
const app = makeApp(stores)
await runAhead(routes)

/** Cloudflare starts and stops copies of a Worker as it likes, and the first request of one is slower. */
let isFirst = true
/** Written first, so that a request that Cloudflare stops has said it too. */
function sayWhetherFirst() {
  console.log(JSON.stringify({ first: isFirst }))
  isFirst = false
}

/**
 * The test Worker of docs/runbooks/first-test-on-cloudflare.md: the app and its scheduled run, with
 * lines that say what was the first of a new copy, and which times belong to a scheduled run.
 */
export default {
  async fetch(request, env) {
    sayWhetherFirst()
    return app.fetch(request, env)
  },
  async scheduled({ scheduledTime }, env) {
    sayWhetherFirst()
    const reference = new Date(scheduledTime).toISOString()
    log({ route: "scheduled", status: 200, reference, ms: 0 })
    await lookAfterEverything(makeContainer(env, stores))
  },
} satisfies ExportedHandler<Env>
