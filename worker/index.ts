import { env } from "cloudflare:workers"
import { makeApp } from "@/server/app"
import { makeStores } from "@/server/container"

const app = makeApp(makeStores(env))

export default { fetch: app.fetch } satisfies ExportedHandler<Env>
