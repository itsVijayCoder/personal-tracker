import { drizzle } from "drizzle-orm/d1"

export const openDatabase = (env: Pick<Env, "DB">) => drizzle(env.DB)

export type Database = ReturnType<typeof openDatabase>
