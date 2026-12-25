/** Fails when the database does not answer. */
export async function pingDatabase(database: D1Database): Promise<void> {
  await database.prepare("SELECT 1").first()
}
