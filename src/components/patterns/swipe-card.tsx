"use client"

import { cva } from "class-variance-authority"
import {
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
} from "react"
import { Button } from "@/components/ui/button"
import type { Area } from "@/shared/area"
import { areaNames } from "./area-dot"
import { ButtonPair } from "./button-pair"
import { followFinger } from "./drag"
import { springTo } from "./moves"

/** `yes` is the white button and to the right, `no` the dark one and to the left. */
export type Side = "yes" | "no"

interface CardChoice {
  label: string
  /** A sheet asks for more first, so the card stays where it is. */
  asks: boolean
}

/** One question with two answers. */
export interface Question {
  key: string
  area: Area
  title: string
  text: string
  yes: CardChoice
  no: CardChoice
}

/** Where a card is when it is let go, in px, and how fast it goes. */
export interface Flight {
  dx: number
  speed: number
}

/** So far, with what the speed adds, a swipe is an answer. */
const far = 120
/** How long the speed of a finger carries on, in seconds. */
const carries = 0.2
/** From where a card comes back, and how it leans there. */
const outside = 430
const lean = 1 / 26
const mostLean = 14
/** Half a pixel stands still. */
const near = 0.5

const face = cva(
  "col-start-1 row-start-1 flex min-w-0 origin-bottom flex-col rounded-3xl px-4.5 pt-4.5 pb-4 text-on-solid edge inset-shadow-[0_1px_0_var(--solid-edge)] bg-linear-165 from-transparent from-35% to-solid-shade [--ring:var(--on-solid)]",
  {
    variants: {
      area: {
        money: "bg-solid-money",
        health: "bg-solid-health",
        ideas: "bg-solid-ideas",
        documents: "bg-solid-documents",
      },
    },
  },
)

/** A card of the stack without a finger on it: each one lies a little lower and smaller. */
export const restingAt = (at: number): string =>
  `translateY(${String(at * 11)}px) scale(${String(1 - at * 0.05)})`

const sideways = (dx: number): string => {
  const degrees = Math.max(-mostLean, Math.min(mostLean, dx * lean))
  return `translateX(${String(dx)}px) rotate(${String(degrees)}deg)`
}

/** Moves a card, and shows on it what the answer would be. */
function drawAt(element: HTMLElement, dx: number): void {
  element.style.transform = sideways(dx)
  const part = Math.min(Math.abs(dx) / far, 1)
  for (const name of element.querySelectorAll<HTMLElement>("[data-side]")) {
    const isThis = name.dataset.side === (dx > 0 ? "yes" : "no")
    name.style.opacity = String(isThis ? part : 0)
  }
}

interface FaceProps {
  question: Question
  titleId?: string
  /** "3 decisions" */
  rest: string
  /** Nobody can press them on a card that is on its way out, or not yet at the top. */
  onAnswer?: (side: Side) => void
}

function Face({ question, titleId, rest, onAnswer }: FaceProps) {
  const { area, title, text, yes, no } = question
  const press = (side: Side) =>
    onAnswer && {
      onClick: () => {
        onAnswer(side)
      },
    }
  return (
    <>
      <div className="flex min-h-6.5 items-center justify-between gap-2 text-sm">
        <span className="font-semibold">{areaNames[area]}</span>
        <span>{rest}</span>
      </div>
      {(["yes", "no"] as const).map((side) => (
        <span
          key={side}
          aria-hidden
          data-side={side}
          className="edge absolute top-4 rounded-lg bg-on-solid px-2.75 py-1 font-bold text-solid-ink opacity-0 data-[side=no]:left-4 data-[side=yes]:right-4"
        >
          {question[side].label}
        </span>
      ))}
      <h2 id={titleId} className="mt-3 mb-1.75 font-display text-2xl wrap-anywhere">
        {title}
      </h2>
      <p className="mb-4 wrap-anywhere">{text}</p>
      <div className="mt-auto">
        <ButtonPair>
          <Button variant="shade" data-answer="no" aria-keyshortcuts="ArrowLeft" {...press("no")}>
            {no.label}
          </Button>
          <Button
            variant="solid"
            data-answer="yes"
            aria-keyshortcuts="ArrowRight"
            {...press("yes")}
          >
            {yes.label}
          </Button>
        </ButtonPair>
      </div>
    </>
  )
}

interface SwipeCardProps {
  ref?: Ref<HTMLElement>
  question: Question
  rest: string
  /** Its place in the stack. Only the first one can be answered. */
  at: number
  /** The side it went to before it was taken back, where it now comes from. */
  from?: Side | undefined
  /** How near it is to an answer, from 0 to 1, while it is held and after. */
  onMove?: (part: number, isHeld: boolean) => void
  /** It was let go or pressed. A card that asks for more goes back to its place by itself. */
  onAnswer: (side: Side, flight: Flight) => void
}

/**
 * A question that is answered with a swipe, a button or an arrow key. It follows the finger, says
 * what letting go would mean, and springs back when that is not far enough.
 */
export function SwipeCard({ question, rest, at, from, onMove, onAnswer }: SwipeCardProps) {
  const card = useRef<HTMLElement>(null)
  const stop = useRef<() => void>(undefined)
  const place = useRef(0)
  const titleId = useId()
  const isTop = at === 0

  const draw = (dx: number, isHeld: boolean) => {
    if (card.current === null) return
    place.current = dx
    drawAt(card.current, dx)
    onMove?.(Math.min(Math.abs(dx) / far, 1), isHeld)
  }
  /** Back to its place in the stack, from wherever it is. */
  const swingBack = (dx: number, speed: number) => {
    const { current: element } = card
    if (element === null) return
    stop.current?.()
    element.style.transition = "none"
    stop.current = springTo(element, { from: dx, to: 0, velocity: speed, near }, (value) => {
      draw(value, false)
      if (value === 0) element.style.transition = ""
    })
  }

  const comeBack = useEffectEvent(() => {
    if (from !== undefined) swingBack(from === "yes" ? outside : -outside, 0)
  })
  useLayoutEffect(() => {
    comeBack()
  }, [])
  useEffect(() => () => stop.current?.(), [])

  const answer = (side: Side, flight: Flight) => {
    if (question[side].asks) swingBack(flight.dx, flight.speed)
    else stop.current?.()
    onAnswer(side, flight)
  }
  const press = (event: PointerEvent<HTMLElement>) => {
    const { currentTarget: element } = event
    let held = 0
    followFinger(event, {
      start: () => {
        // It can be caught on its way back.
        stop.current?.()
        held = place.current
        element.style.transition = "none"
      },
      move: ({ dx }) => {
        draw(held + dx, true)
      },
      drop: ({ dx: moved, speed }) => {
        // Answered on another device meanwhile.
        if (!element.isConnected) return
        const dx = held + moved
        const to = dx + speed * carries
        if (Math.abs(to) > far) answer(to > 0 ? "yes" : "no", { dx, speed })
        else swingBack(dx, speed)
      },
      cancel: () => {
        swingBack(place.current, 0)
      },
    })
  }
  const pressKey = (event: KeyboardEvent) => {
    const { key, repeat } = event
    if (key !== "ArrowRight" && key !== "ArrowLeft") return
    event.preventDefault()
    // A key that is held down answers one question, not all of them.
    if (!repeat) answer(key === "ArrowRight" ? "yes" : "no", { dx: 0, speed: 0 })
  }

  return (
    <article
      ref={card}
      aria-labelledby={titleId}
      data-slot="swipe-card"
      {...(isTop
        ? { onPointerDown: press, onKeyDown: pressKey }
        : { inert: true, "aria-hidden": true })}
      style={{ transform: restingAt(at), zIndex: 3 - at }}
      className={face({
        area: question.area,
        className:
          "relative cursor-grab touch-pan-y transition-[transform,opacity] duration-(--time-content) ease-drawer select-none starting:opacity-0",
      })}
    >
      <Face
        question={question}
        titleId={titleId}
        rest={rest}
        {...(isTop && {
          onAnswer: (side: Side) => {
            answer(side, { dx: 0, speed: 0 })
          },
        })}
      />
      <div
        aria-hidden
        style={{ opacity: at * 0.4 }}
        className="mark pointer-events-none absolute inset-0 rounded-3xl bg-scrim transition-opacity duration-(--time-content)"
      />
    </article>
  )
}

interface FlyingCardProps extends Pick<SwipeCardProps, "question" | "rest"> {
  side: Side
  flight: Flight
  onGone: () => void
}

/** An answered card on its way out, as fast as the finger was. The next one can be answered already. */
export function FlyingCard({ question, rest, side, flight, onGone }: FlyingCardProps) {
  const card = useRef<HTMLElement>(null)
  const fly = useEffectEvent(() => {
    const { current: element } = card
    if (element === null) return
    const { dx: from, speed: velocity } = flight
    const width = element.offsetWidth
    const to = (side === "yes" ? 1 : -1) * (width + 70)
    return springTo(element, { from, to, velocity, near: 4 }, (dx) => {
      drawAt(element, dx)
      element.style.opacity = String(Math.min(1, 2 - (2 * Math.abs(dx)) / width))
      if (dx === to) onGone()
    })
  })
  useLayoutEffect(() => fly(), [])
  return (
    <article
      ref={card}
      inert
      aria-hidden
      className={face({
        area: question.area,
        className: "pointer-events-none relative z-10 will-change-transform",
      })}
    >
      <Face question={question} rest={rest} />
    </article>
  )
}
