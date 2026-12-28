import type { PointerEventHandler, ReactNode, Ref } from "react"
import { MoreButton } from "./more-button"

interface SkyFrameProps {
  /** Its warmth is written here while a day is chosen. */
  sky?: Ref<HTMLDivElement>
  /** The figure and its words. */
  header: ReactNode
  onPointerDown?: PointerEventHandler<HTMLElement>
  /** The line and the ground below it. */
  children: ReactNode
}

/** The sky at the top of Home, whether its figure is known or not, so that nothing jumps. */
export function SkyFrame({ sky, header, onPointerDown, children }: SkyFrameProps) {
  return (
    <div
      {...(onPointerDown && { onPointerDown, "data-draggable": true })}
      className="relative isolate flex min-h-[calc(372px+var(--safe-top))] flex-col overflow-hidden text-on-sky data-draggable:cursor-ew-resize data-draggable:touch-pan-y data-draggable:select-none wide:min-h-82.5"
    >
      <div ref={sky} data-slot="sky" aria-hidden className="mark sky absolute inset-0 -z-10" />
      <div className="relative z-10 pt-[calc(14px+var(--safe-top))] pr-[calc(76px+var(--safe-right))] pl-[calc(22px+var(--safe-left))] [--ring:var(--on-sky)] wide:pr-5.5 wide:pl-5.5">
        {header}
      </div>
      <div className="absolute top-[calc(12px+var(--safe-top))] right-[calc(16px+var(--safe-right))] z-10">
        <MoreButton variant="glass" />
      </div>
      {children}
    </div>
  )
}
