import { env } from "cloudflare:workers"
import { makeApp } from "@/server/app"
import { makeContainer, makeStores } from "@/server/container"
import { log } from "@/server/log"

const stores = makeStores(env)
const app = makeApp(stores)

/**
 * The test Worker of docs/runbooks/first-test-on-cloudflare.md: the app, and a scheduled run that
 * reads the database and leaves one line. The real daily job comes with its own milestone.
 */
export default {
  fetch: app.fetch,
  async scheduled({ scheduledTime }, env) {
    const { clock } = makeContainer(env, stores)
    const start = clock.now()
    await env.DB.prepare("SELECT revision FROM data_state").first()
    const reference = new Date(scheduledTime).toISOString()
    log({ route: "scheduled", status: 200, reference, ms: clock.now() - start })
  },
} satisfies ExportedHandler<Env>
