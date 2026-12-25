"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"

/** Drawn 30 high, answers to 44. Blue whatever the main buttons are, as it is not one of them. */
export function Switch(props: Omit<SwitchPrimitive.Root.Props, "className">) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className="edge relative inline-flex h-7.5 w-12.5 shrink-0 cursor-pointer items-center rounded-full bg-switch-off transition-colors duration-(--time-quick) after:absolute after:-inset-x-0.5 after:-inset-y-1.75 data-checked:bg-solid-money data-disabled:opacity-40"
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="edge size-6 translate-x-0.75 rounded-full bg-switch-thumb shadow-raised transition-transform duration-(--time-quick) ease-out data-checked:translate-x-5.75"
      />
    </SwitchPrimitive.Root>
  )
}
