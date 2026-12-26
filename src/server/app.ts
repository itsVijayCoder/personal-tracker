import { Hono } from "hono"
import { AppError } from "@/shared/errors"
import { healthCheck } from "@/shared/health-check"
import { newId } from "@/shared/id"
import { answerError } from "./answers"
import { makeContainer } from "./container"
import { defineRoute } from "./define-route"
import { log } from "./log"
import { accessRoutes } from "./routes/access"
import { moneyRoutes } from "./routes/money"
import { settingsRoutes } from "./routes/settings"
import { timelineRoutes } from "./routes/timeline"

export const routes = [
  defineRoute(healthCheck, (use) => use.checkHealth),
  ...accessRoutes,
  ...settingsRoutes,
  ...moneyRoutes,
  ...timelineRoutes,
]

export const app = new Hono<{ Bindings: Env }>()

for (const { method, path, handle } of routes) {
  app.on(method, path, (c) => handle(c.req.raw, makeContainer(c.env)))
}

/** Requests that reach no route, and failures outside one. */
function answerOutside(error: unknown): Response {
  const reference = newId()
  const response = answerError(error, reference)
  log({ route: "none", status: response.status, reference, ms: 0 }, error)
  return response
}

app.notFound(() => answerOutside(new AppError("not_found", "This address does not exist.")))
app.onError((error) => answerOutside(error))
