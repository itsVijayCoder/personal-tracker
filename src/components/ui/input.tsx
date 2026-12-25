import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"

export function Input({ className, ...props }: InputPrimitive.Props) {
  return (
    <InputPrimitive
      data-slot="input"
      className={cn(
        "edge w-full min-w-0 rounded-lg bg-secondary p-4 text-xl leading-normal outline-offset-0 select-text placeholder:text-muted-foreground disabled:opacity-40",
        className,
      )}
      {...props}
    />
  )
}
