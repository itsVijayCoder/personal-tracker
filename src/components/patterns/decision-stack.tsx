"use client"

import { useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { Icon } from "./icon"
import {
  type Flight,
  FlyingCard,
  type Question,
  restingAt,
  type Side,
  SwipeCard,
} from "./swipe-card"

interface DecisionStackProps {
  /** What it is, for a screen reader. */
  title: string
  /** The first one is asked. An answered one is left out by who keeps them. */
  questions: readonly Question[]
  onAnswer: (key: string, side: Side) => void
}

interface Flying {
  question: Question
  rest: string
  side: Side
  flight: Flight
}

/** More than these are not seen, only counted. */
const visible = 3

/** What needs an answer, one question at a time. Up to three of the cards can be seen. */
export function DecisionStack({ title, questions, onAnswer }: DecisionStackProps) {
  const stack = useRef<HTMLElement>(null)
  const [flying, setFlying] = useState<readonly Flying[]>([])
  /** To which side each card went, in case it is taken back. */
  const [left, setLeft] = useState<Readonly<Partial<Record<string, Side>>>>({})
  /** The button that was pressed on the last card, for the next one to have the focus. */
  const focus = useRef<Side>(undefined)

  const waiting = questions.filter(
    ({ key }) => !flying.some(({ question }) => question.key === key),
  )
  const shown = waiting.slice(0, visible)
  const restOf = (at: number) => {
    const count = waiting.length - at
    return count > 1 ? `${String(count)} decisions` : "Last one"
  }

  /** The cards behind the first one rise as far as it is on its way. */
  const rise = (part: number, isHeld: boolean) => {
    const cards = stack.current?.querySelectorAll<HTMLElement>("[data-slot=swipe-card]") ?? []
    Array.from(cards)
      .slice(1)
      .forEach((card, behind) => {
        card.style.transition = isHeld ? "none" : ""
        card.style.transform = restingAt(behind + 1 - (isHeld ? part : 0))
      })
  }

  const answer = (question: Question, side: Side, flight: Flight) => {
    const { key } = question
    setLeft((before) => ({ ...before, [key]: side }))
    if (!question[side].asks) {
      if (stack.current?.contains(document.activeElement)) focus.current = side
      rise(0, false)
      setFlying((all) => [...all, { question, rest: restOf(0), side, flight }])
    }
    onAnswer(key, side)
  }

  const top = shown[0]?.key
  const goOn = useEffectEvent(() => {
    const { current: side } = focus
    focus.current = undefined
    if (side === undefined) return
    const next = stack.current?.querySelector<HTMLElement>(
      `[data-slot=swipe-card] [data-answer=${side}], [data-slot=done]`,
    )
    next?.focus({ preventScroll: true })
  })
  useLayoutEffect(() => {
    goOn()
  }, [top])

  return (
    <section
      ref={stack}
      aria-label={title}
      className="relative mt-3.5 mr-[calc(-1*var(--page-right,0px))] ml-[calc(-1*var(--page-left,0px))] grid overflow-x-clip pr-[var(--page-right,0px)] pl-[var(--page-left,0px)] wide:mx-0 wide:overflow-x-visible wide:px-0"
      style={{ paddingBottom: Math.max(0, shown.length - 1) * 11 }}
    >
      {shown.length === 0 && (
        <div
          data-slot="done"
          tabIndex={-1}
          className="edge col-start-1 row-start-1 flex items-center gap-3.5 self-start rounded-2xl bg-card p-4.5 shadow-box outline-none"
        >
          <span className="edge grid size-10.5 shrink-0 place-items-center rounded-full bg-secondary">
            <Icon name="check" className="size-5 animate-draw" />
          </span>
          <div>
            <h2 className="text-lg font-bold tracking-tight">Nothing needs you</h2>
            <p className="text-sm text-muted-foreground">You are up to date.</p>
          </div>
        </div>
      )}
      {shown.map((question, at) => (
        <SwipeCard
          key={question.key}
          question={question}
          rest={restOf(at)}
          at={at}
          from={left[question.key]}
          onMove={rise}
          onAnswer={(side, flight) => {
            answer(question, side, flight)
          }}
        />
      ))}
      {flying.map(({ question, ...way }) => (
        <FlyingCard
          key={question.key}
          question={question}
          {...way}
          onGone={() => {
            setFlying((all) => all.filter((one) => one.question.key !== question.key))
          }}
        />
      ))}
    </section>
  )
}
