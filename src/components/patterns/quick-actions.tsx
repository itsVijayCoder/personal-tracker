import { Icon, type IconName } from "./icon"

interface QuickActionsProps {
  label: string
  actions: readonly { icon: IconName; label: string; onPress: () => void }[]
}

/** What is done most often on a page, side by side at its top. */
export function QuickActions({ label, actions }: QuickActionsProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.75rem),1fr))] gap-2.25"
    >
      {actions.map(({ icon, label: name, onPress }) => (
        <button
          key={name}
          type="button"
          onClick={onPress}
          className="press edge flex min-h-13 items-center justify-center gap-2 rounded-[17px] bg-card font-semibold shadow-box"
        >
          <span className="edge grid size-6 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
            <Icon name={icon} className="size-3.5" />
          </span>
          {name}
        </button>
      ))}
    </div>
  )
}
