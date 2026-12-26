"use client"

import type { ReactNode } from "react"
import { buttonVariants } from "@/components/ui/button"
import { Choices } from "@/components/ui/choices"
import { Icon, type IconName } from "./icon"

interface ChoicePillsProps<Value extends string> {
  label: string
  value: Value | null
  onChange: (value: Value) => void
  options: readonly { value: Value; label: string; icon?: IconName }[]
  /** A button of the same shape that makes one more. */
  children?: ReactNode
}

/** One of the things the owner has named, as many as there are. */
export function ChoicePills<Value extends string>({ children, ...props }: ChoicePillsProps<Value>) {
  return (
    <div className="flex flex-wrap gap-2">
      <Choices
        {...props}
        className="contents"
        optionClassName={buttonVariants({
          variant: "secondary",
          size: "pill",
          className: "cursor-pointer data-checked:bg-primary data-checked:text-primary-foreground",
        })}
      >
        {({ icon, label }, id) => (
          <>
            {icon && <Icon name={icon} />}
            <span id={id} className="wrap-anywhere">
              {label}
            </span>
          </>
        )}
      </Choices>
      {children}
    </div>
  )
}
