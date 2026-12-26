"use client"

import { useEffect, useRef } from "react"
import { Choices } from "@/components/ui/choices"
import { Icon, type IconName } from "./icon"

interface CategoryGridProps<Value extends string> {
  label: string
  value: Value | null
  onChange: (value: Value) => void
  options: readonly { value: Value; label: string; icon: IconName }[]
  onNew: () => void
}

const tile =
  "press group flex min-h-15.5 min-w-0 cursor-pointer flex-col items-center gap-1 rounded-lg pt-1 text-[0.75rem] leading-tight font-medium tracking-[-0.015em] data-checked:font-bold short:min-h-14 short:gap-0.75"
const square =
  "edge grid size-9.5 shrink-0 place-items-center rounded-[14px] short:size-8.5 short:rounded-sm pair:size-11"
/** A long name takes a little of the gaps, then it is cut. */
const name = "-mx-0.5 max-w-[calc(100%+4px)] self-center truncate"

/** A tile for each category, four across, and one more that makes a new one. */
export function CategoryGrid<Value extends string>({
  options,
  onNew,
  ...props
}: CategoryGridProps<Value>) {
  const place = useRef<HTMLDivElement>(null)
  const { value } = props
  // A word in the note can pick one that is further down.
  useEffect(() => {
    if (value !== null)
      place.current?.querySelector("[data-checked]")?.scrollIntoView({ block: "nearest" })
  }, [value])

  return (
    <div
      ref={place}
      data-slot="category-grid"
      className="-mx-1 min-h-32 flex-[1_1_128px] overflow-y-auto overscroll-contain px-1 pb-3 [scrollbar-width:none] max-pair:mask-b-from-[calc(100%-16px)] short:min-h-20 short:basis-20 pair:max-h-100 pair:min-h-62.5"
    >
      {/* Fewer across when text is large. Side by side with the keys, a long name gets more room. */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(max(4rem,25%_-_4px),1fr))] gap-x-1 gap-y-0.5 pair:grid-cols-[repeat(4,minmax(0,auto))] pair:gap-x-1.5 pair:gap-y-2">
        <Choices {...props} options={options} className="contents" optionClassName={tile}>
          {({ icon, label }, id) => (
            <>
              <span
                className={`${square} bg-secondary group-data-checked:bg-primary group-data-checked:text-primary-foreground`}
              >
                <Icon name={icon} className="size-5" />
              </span>
              <span id={id} className={name}>
                {label}
              </span>
            </>
          )}
        </Choices>
        <button type="button" onClick={onNew} className={tile}>
          <span className={`${square} border-[1.5px] border-border`}>
            <Icon name="plus" className="size-5" />
          </span>
          <span className={name}>New</span>
        </button>
      </div>
    </div>
  )
}
