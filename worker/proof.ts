import { env } from "cloudflare:workers"
import { makeApp, routes } from "@/server/app"
import { makeContainer, makeStores } from "@/server/container"
import { log } from "@/server/log"
import { runAhead } from "@/server/run-ahead"

const stores = makeStores(env)
const app = makeApp(stores)
await runAhead(routes)

/** Cloudflare starts and stops copies of a Worker as it likes, and the first request of one is slower. */
let isFirst = true

/**
 * The test Worker of docs/runbooks/first-test-on-cloudflare.md: the app, a line that says which
 * requests were the first of a new copy, and a scheduled run that reads the database and leaves one
 * line. The real daily job comes with its own milestone.
 */
export default {
  async fetch(request, env) {
    // Written first, so that a request that Cloudflare stops has said it too.
    console.log(JSON.stringify({ first: isFirst }))
    isFirst = false
    return app.fetch(request, env)
  },
  async scheduled({ scheduledTime }, env) {
    const { clock } = makeContainer(env, stores)
    const start = clock.now()
    await env.DB.prepare("SELECT revision FROM data_state").first()
    const reference = new Date(scheduledTime).toISOString()
    log({ route: "scheduled", status: 200, reference, ms: clock.now() - start })
  },
} satisfies ExportedHandler<Env>
