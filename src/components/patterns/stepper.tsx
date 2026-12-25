"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { fit } from "@/components/text/fit"
import { Icon } from "./icon"

interface StepperProps {
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step: number
  unit?: string
  /** How the value is written when it is not being typed. */
  format?: (value: number) => string
  label: string
}

type Direction = 1 | -1

/** How long a press lasts until it repeats, and how often it does, in ms. */
const hold = { wait: 400, every: 80 }

/** Calls `onRepeat` again and again while a direction is held. */
function useHold(onRepeat: (direction: Direction) => void) {
  const [held, setHeld] = useState<Direction>()
  const repeated = useRef(false)
  const repeat = useEffectEvent((direction: Direction) => {
    repeated.current = true
    onRepeat(direction)
  })

  useEffect(() => {
    if (held === undefined) return
    let timer = setTimeout(function again() {
      repeat(held)
      timer = setTimeout(again, hold.every)
    }, hold.wait)
    return () => {
      clearTimeout(timer)
    }
  }, [held])

  const release = () => {
    setHeld(undefined)
  }
  return (direction: Direction) => ({
    onPointerDown: () => {
      repeated.current = false
      setHeld(direction)
    },
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: release,
    onClick: () => {
      // The click at the end of a hold.
      if (repeated.current) repeated.current = false
      else onRepeat(direction)
    },
  })
}

/** A number that is close to the last one. Goes in steps, or is typed. */
export function Stepper({
  value,
  onChange,
  min,
  max,
  step,
  unit,
  format = String,
  label,
}: StepperProps) {
  const [typed, setTyped] = useState<string>()

  const change = (wanted: number) => {
    const decimals = String(step).split(".")[1]?.length ?? 0
    const inSteps = Number((Math.round(wanted / step) * step).toFixed(decimals))
    const next = Math.min(Math.max(inSteps, min), max)
    if (next !== value) onChange(next)
    return next
  }
  /** Takes what was typed, if it is a number. */
  const commit = () => {
    const number = Number(typed?.trim().replace(",", ".") || NaN)
    return Number.isNaN(number) ? value : change(number)
  }
  const go = (direction: Direction) =>
    change((typed === undefined ? value : commit()) + direction * step)

  const held = useHold(go)
  const text = typed ?? format(value)
  const inWords = unit === undefined ? format(value) : `${format(value)} ${unit}`

  const button = (direction: Direction, name: string) => (
    <button
      type="button"
      aria-label={name}
      // Not `disabled`: a finger that is still down would never be let go.
      aria-disabled={direction === 1 ? value >= max : value <= min}
      className="press edge grid size-15.5 shrink-0 place-items-center rounded-full bg-secondary aria-disabled:opacity-40"
      {...held(direction)}
    >
      <Icon name={direction === 1 ? "plus" : "minus"} className="size-6" />
    </button>
  )

  return (
    <div role="group" aria-label={label} className="@container">
      <div className="flex items-center justify-between gap-3">
        {button(-1, "Less")}
        <span
          className="flex items-baseline font-display text-4xl whitespace-nowrap"
          style={{
            fontSize: fit(
              "figure",
              unit === undefined ? text : `${text} ${unit}`,
              "100cqi - 148px",
            ),
          }}
        >
          <span className="relative min-w-[1ch]">
            {/* As wide as the text, which an input is not by itself. */}
            <span aria-hidden className="invisible whitespace-pre">
              {text}
            </span>
            <input
              role="spinbutton"
              aria-label={label}
              aria-valuemin={min}
              aria-valuemax={max}
              aria-valuenow={value}
              aria-valuetext={inWords}
              inputMode="decimal"
              autoComplete="off"
              className="absolute inset-0 w-full rounded-xs text-center select-text"
              value={text}
              onFocus={({ currentTarget }) => {
                setTyped(String(value))
                // Once React has written the plain number.
                requestAnimationFrame(() => {
                  currentTarget.select()
                })
              }}
              onChange={({ currentTarget }) => {
                setTyped(currentTarget.value)
              }}
              onBlur={() => {
                commit()
                setTyped(undefined)
              }}
              onKeyDown={(event) => {
                const { key } = event
                if (key === "Enter") setTyped(String(commit()))
                if (key !== "ArrowUp" && key !== "ArrowDown") return
                event.preventDefault()
                setTyped(String(go(key === "ArrowUp" ? 1 : -1)))
              }}
            />
          </span>
          {unit !== undefined && (
            <span className="ml-[0.2em] font-sans text-[0.5em] font-normal tracking-normal">
              {unit}
            </span>
          )}
        </span>
        {button(1, "More")}
      </div>
      <output className="sr-only">{inWords}</output>
    </div>
  )
}
