/** Long enough for a slow browser to begin reading. After that the text goes out of memory. */
const kept = 60_000

/** Hands a file to the browser, which asks where to put it or puts it with the downloads. */
export function saveFile(name: string, type: string, text: string): void {
  const address = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement("a")
  link.href = address
  link.download = name
  link.click()
  setTimeout(() => {
    URL.revokeObjectURL(address)
  }, kept)
}
