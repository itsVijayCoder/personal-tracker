import { AppError } from "@/shared/errors"

/** Reads the body as text, and stops as soon as it is longer than allowed, whatever it claims. */
async function readText(request: Request, maxBytes: number): Promise<string> {
  const decoder = new TextDecoder()
  let text = ""
  let bytes = 0
  const body: ReadableStream<Uint8Array> | null = request.body
  for await (const part of body ?? []) {
    bytes += part.byteLength
    if (bytes > maxBytes) throw new AppError("too_large", "This is too much to save at once.")
    text += decoder.decode(part, { stream: true })
  }
  return text + decoder.decode()
}

export async function readBody(request: Request, maxBytes: number): Promise<unknown> {
  try {
    return JSON.parse(await readText(request, maxBytes))
  } catch (error) {
    if (error instanceof AppError) throw error
    // A connection that broke, or something that is not JSON.
    throw new AppError("invalid", "The request could not be read. Try again.")
  }
}
