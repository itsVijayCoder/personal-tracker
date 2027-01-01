import { cn } from "cn"
import Link from "next/link"
import type { ReactNode } from "react"
import type { DateKey } from "@/shared/date"
import { type Colour, colours } from "./colours"
import { Icon, type IconName } from "./icon"
import { type Used, UsedBar } from "./meter"

interface ListRowProps {
  lead?: ReactNode
  title: ReactNode
  note?: ReactNode
  /** How much of a limit is used, as a bar. The note says it in words. */
  used?: Used
  value?: ReactNode
  onPress?: () => void
  href?: string
  /** `off` is over or cancelled, and stays to be seen. The words of a `sum` step back behind its amounts. */
  tone?: "plain" | "off" | "sum"
  /** Lower, for something that is only to be seen. */
  isSlim?: boolean
}

/**
 * One line of a list. The value goes below when large text leaves no room for it. What holds the row, a Box or ShowMore, draws the lines between rows.
 */
export function ListRow({
  lead,
  title,
  note,
  used,
  value,
  onPress,
  href,
  tone = "plain",
  isSlim = false,
}: ListRowProps) {
  const off = tone === "off" && "text-muted-foreground line-through"
  const className = cn(
    "flex w-full flex-wrap items-center gap-x-3 text-left",
    isSlim ? "min-h-11.5 py-1.5" : "min-h-14 py-2.25",
  )
  const name = <span className={cn("block", tone !== "sum" && "font-medium", off)}>{title}</span>
  const amount = value !== undefined && (
    <span className={cn("ml-auto text-right font-medium whitespace-nowrap tabular-nums", off)}>
      {value}
    </span>
  )
  const content = (
    <>
      {lead}
      <span className="min-w-[6rem] flex-1 wrap-anywhere">
        {used === undefined ? (
          name
        ) : (
          <>
            {/* The bar and the note have the whole width, below both. */}
            <span className="flex flex-wrap items-baseline gap-x-3">
              {name} {amount}
            </span>
            <span aria-hidden className="my-1.5 block">
              <UsedBar {...used} />
            </span>
          </>
        )}
        {note !== undefined && <span className="block text-xs text-muted-foreground"> {note}</span>}
      </span>
      {used === undefined && amount}
    </>
  )

  if (href !== undefined)
    return (
      <Link href={href} {...(onPress && { onClick: onPress })} className={cn("press", className)}>
        {content}
      </Link>
    )
  if (onPress !== undefined)
    return (
      <button type="button" onClick={onPress} className={cn("press", className)}>
        {content}
      </button>
    )
  return <div className={className}>{content}</div>
}

const dayAndMonth = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
})

/** The day of something that is coming, at the start of a row. */
export function RowDay({ date }: { date: DateKey }) {
  const parts = dayAndMonth.formatToParts(Date.parse(date))
  const part = (wanted: string) => parts.find(({ type }) => type === wanted)?.value
  return (
    <time
      dateTime={date}
      className="w-9.5 shrink-0 text-center text-2xs leading-[1.1] text-muted-foreground"
    >
      <span className="block font-display text-xl leading-[1.1] font-medium text-foreground">
        {part("day")}
      </span>{" "}
      {part("month")}
    </time>
  )
}

/** An icon at the start of a row. */
export function RowIcon({ name }: { name: IconName }) {
  return (
    <span className="edge grid size-10.5 shrink-0 place-items-center rounded-full bg-secondary">
      <Icon name={name} className="size-5" />
    </span>
  )
}

/** The square icon of something the owner named: an account in its colour, a type or a category. */
export function RowMark({ name, colour }: { name: IconName; colour?: Colour }) {
  return (
    <span
      className={cn(
        "edge grid size-9.5 shrink-0 place-items-center rounded-sm",
        colour === undefined ? "bg-secondary" : `text-on-account ${colours[colour]}`,
      )}
    >
      <Icon name={name} className="size-4.75" />
    </span>
  )
}
