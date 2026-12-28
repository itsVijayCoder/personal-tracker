import { buttonVariants } from "@/components/ui/button"
import { rupees } from "@/shared/money"
import { Amount } from "./amount"

const line = "M0 30H40V38H70V46H92V6H120V16H170V26H230V32H300"
/** Nobody's figure, and long enough to show how large numbers are written. */
const example = rupees(123_456)

/** A small Home in the look that is chosen now. Only a picture, so nothing in it can be pressed. */
export function LookPreview() {
  return (
    <div
      aria-hidden
      data-slot="look-preview"
      className="pointer-events-none mb-3.5 overflow-hidden rounded-2xl border border-border bg-background shadow-box select-none"
    >
      <div className="relative isolate h-32 text-on-sky">
        <div data-slot="sky" className="mark sky absolute inset-0 -z-10" />
        <p className="px-4 pt-3">
          <Amount value={example} size="title" />
        </p>
        <svg
          viewBox="0 0 300 70"
          preserveAspectRatio="none"
          className="mark absolute inset-x-0 bottom-0 h-17.5 w-full"
        >
          <path d={`${line}V70H0z`} className="fill-background" />
          <path
            d={line}
            vectorEffect="non-scaling-stroke"
            className="fill-none stroke-on-sky stroke-[2.5px]"
          />
        </svg>
      </div>
      <div className="grid grid-cols-2 gap-2.5 px-3.5 pt-2.5 pb-3.5">
        <span data-slot="look-button" className={buttonVariants()}>
          Keep it
        </span>
        <span className={buttonVariants({ variant: "secondary" })}>Cancel it</span>
      </div>
    </div>
  )
}
