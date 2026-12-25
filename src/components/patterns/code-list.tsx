/** Codes to write down or to copy. Each is in fours, and breaks between two of them. */
export function CodeList({ codes }: { codes: readonly string[] }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-1.5">
      {codes.map((code) => (
        <li
          key={code}
          className="edge rounded-sm bg-secondary px-3 py-2 text-center font-mono text-sm font-semibold text-balance text-foreground select-text"
        >
          {code}
        </li>
      ))}
    </ul>
  )
}
