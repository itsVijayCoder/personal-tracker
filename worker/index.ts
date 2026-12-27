import { env } from "cloudflare:workers"
import { makeApp, routes } from "@/server/app"
import { makeContainer, makeStores } from "@/server/container"
import { lookAfterEverything } from "@/server/jobs"
import { runAhead } from "@/server/run-ahead"

const stores = makeStores(env)
const app = makeApp(stores)
await runAhead(routes)

export default {
  fetch: app.fetch,
  scheduled: (_controller, env) => lookAfterEverything(makeContainer(env, stores)),
} satisfies ExportedHandler<Env>
