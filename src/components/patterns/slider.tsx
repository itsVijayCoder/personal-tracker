"use client"

interface SliderProps {
  label: string
  value: number
  max: number
  step: number
  onChange: (value: number) => void
  /** What the value means, for somebody who does not see the words beside it. */
  valueText: string
}

/** An amount that is tried out, from nothing up. What it comes to is said below it, at once. */
export const Slider = ({ label, value, max, step, onChange, valueText }: SliderProps) => (
  <input
    type="range"
    aria-label={label}
    aria-valuetext={valueText}
    className="slider"
    min={0}
    {...{ value, max, step }}
    onChange={({ currentTarget }) => {
      onChange(Number(currentTarget.value))
    }}
  />
)
