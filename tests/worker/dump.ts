import { env } from "cloudflare:workers"

const ours = `
  SELECT name FROM sqlite_schema WHERE type = 'table'
  AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name != 'd1_migrations' ORDER BY name
`

/** Every row of every table. Each commit raises the revision, so none can go unseen. */
export async function dump(): Promise<Record<string, unknown[]>> {
  const { results: tables } = await env.DB.prepare(ours).all<{ name: string }>()
  const rows = await env.DB.batch(
    tables.map(({ name }) => env.DB.prepare(`SELECT * FROM "${name}"`)),
  )
  return Object.fromEntries(tables.map(({ name }, index) => [name, rows[index]?.results ?? []]))
}
