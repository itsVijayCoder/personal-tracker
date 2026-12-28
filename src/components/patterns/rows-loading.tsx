import { Box } from "./box"

/** The shape of a list whose rows are still on their way. */
export const RowsLoading = () => (
  <Box>
    <RowShapes />
  </Box>
)

/** The same inside a box that is there already. */
export function RowShapes() {
  return (
    <>
      <p role="status" className="sr-only">
        Reading the list…
      </p>
      {["w-32", "w-40", "w-24", "w-36"].map((width) => (
        <div key={width} aria-hidden className="flex min-h-14 items-center gap-3">
          <span className="edge size-9.5 rounded-sm bg-secondary" />
          <span className={`edge h-3.5 rounded-xs bg-secondary ${width}`} />
        </div>
      ))}
    </>
  )
}
