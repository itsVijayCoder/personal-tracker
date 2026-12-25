import type { Places } from "@/components/patterns/places"

/** Only what is built. A place joins with its first page. */
export const places: Places = {
  bar: [
    { name: "Home", href: "/", icon: "home" },
    { name: "Money", href: "/money", icon: "money" },
    { name: "Health", href: "/health", icon: "health" },
    { name: "Ideas", href: "/ideas", icon: "ideas" },
  ],
  more: [
    {
      name: "Documents",
      href: "/documents",
      icon: "documents",
      note: "Expiry dates, soonest first",
    },
    {
      name: "Settings",
      href: "/settings",
      icon: "settings",
      note: "Look, home, money, reminders, privacy",
    },
  ],
}
