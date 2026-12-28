import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

export const buttonVariants = cva(
  "press edge inline-flex max-w-full shrink-0 items-center justify-center font-semibold disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-secondary text-secondary-foreground",
        // Floats over the sky.
        glass: "bg-glass text-foreground",
        // On the solid colour of an area, the first choice and the other one.
        solid: "bg-on-solid text-solid-ink",
        shade: "bg-solid-button text-on-solid",
        destructive: "text-destructive",
        // Words that can be pressed, in the colour of what is around them.
        ghost: "",
      },
      size: {
        default: "min-h-11.5 gap-2 rounded-md px-4.5 py-2 text-center [&_svg]:size-5",
        wide: "min-h-13 w-full gap-2 rounded-md px-4.5 py-2 text-center [&_svg]:size-5",
        // Drawn 36 high, answers to 46.
        sm: "relative min-h-9 gap-1 rounded-xl pr-3 pl-2 text-sm after:absolute after:inset-x-0 after:-inset-y-1.25 [&_svg]:size-4",
        // The one thing to press on the lock.
        round: "size-25 rounded-full [&_svg]:size-13",
        pill: "min-h-11 gap-2 rounded-md px-3.75 py-2 text-left [&_svg]:size-4.5",
        icon: "size-11 rounded-full [&_svg]:size-5",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
)

export function Button({
  className,
  variant,
  size,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}
