import { env } from "cloudflare:workers"
import { makeApp, routes } from "@/server/app"
import { makeStores } from "@/server/container"
import { runAhead } from "@/server/run-ahead"

const app = makeApp(makeStores(env))
await runAhead(routes)

export default { fetch: app.fetch } satisfies ExportedHandler<Env>
