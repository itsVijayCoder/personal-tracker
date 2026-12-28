import type { ReactNode } from "react"
import type { Paise } from "@/shared/money"
import { Amount } from "./amount"
import type { Colour } from "./colours"
import { Icon, type IconName } from "./icon"

export interface WalletCard {
  id: string
  name: string
  icon: IconName
  colour: Colour
  /** What it is, unless its name says so. */
  type?: string
  /** Beside its name while it is covered. */
  balance: ReactNode
  amount: Paise
  /** What its amount means. */
  note: string
}

interface WalletStackProps {
  label: string
  /** The first one is the nearest to the front. */
  cards: readonly WalletCard[]
  /** The one in front. */
  value: string
  onChange: (id: string) => void
}

const grounds: Record<Colour, string> = {
  ink: "bg-wallet-ink",
  blue: "bg-wallet-blue",
  steel: "bg-wallet-steel",
  indigo: "bg-wallet-indigo",
  teal: "bg-wallet-teal",
  violet: "bg-wallet-violet",
  plum: "bg-wallet-plum",
  clay: "bg-wallet-clay",
}

/**
 * Accounts as cards that lie over each other. All names can be read, and one card is whole. They
 * keep their places in the page and only slide, so that the focus stays where it was.
 */
export function WalletStack({ label, cards, value, onChange }: WalletStackProps) {
  const covered = cards.filter(({ id }) => id !== value).reverse()
  const placeOf = (id: string) =>
    id === value ? covered.length : covered.findIndex((card) => card.id === id)

  return (
    <div
      role="group"
      aria-label={label}
      className="grid"
      style={{ paddingBottom: `${covered.length * 3}rem` }}
    >
      {[...cards].reverse().map(({ id, name, icon, colour, type, balance, amount, note }) => {
        const isInFront = id === value
        return (
          <button
            key={id}
            type="button"
            aria-pressed={isInFront}
            onClick={() => {
              onChange(id)
            }}
            className={`@container edge col-start-1 row-start-1 flex min-h-43 min-w-0 flex-col rounded-[24px] bg-linear-160 from-wallet-sheen to-solid-shade px-4.5 pb-4 text-left text-on-solid shadow-wallet outline-none transition-transform duration-(--time-sheet) ease-drawer [--room:100cqw] [--ring:var(--on-solid)] group ${grounds[colour]}`}
            style={{ transform: `translateY(${placeOf(id) * 3}rem)`, zIndex: placeOf(id) }}
          >
            <span
              data-slot="wallet-name"
              className="-mx-2.5 mt-0.5 flex min-h-11 items-center gap-2.25 rounded-2xl px-2.5 text-sm font-semibold -outline-offset-2 group-focus-visible:outline-2 group-focus-visible:outline-ring"
            >
              <Icon name={icon} className="size-5.25 shrink-0" />
              <span className="min-w-0 truncate">{name}</span>{" "}
              <span className="ml-auto whitespace-nowrap tabular-nums">
                {isInFront ? type : balance}
              </span>
            </span>{" "}
            {isInFront && (
              <>
                <span className="mt-auto block">
                  <Amount value={amount} size="wallet" />
                </span>{" "}
                <span className="mt-1 block text-xs">{note}</span>
              </>
            )}
          </button>
        )
      })}
    </div>
  )
}
