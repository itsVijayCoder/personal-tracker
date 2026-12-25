import type { Places } from "@/components/patterns/places"

/** For the gallery and the tests, where nothing leads anywhere. */
export const samplePlaces: Places = {
  bar: [
    { name: "Home", href: "/", icon: "home" },
    { name: "Money", href: "/money", icon: "money" },
    { name: "Health", href: "/health", icon: "health" },
    { name: "Ideas", href: "/ideas", icon: "ideas" },
  ],
  more: [
    { name: "Documents", href: "/documents", icon: "documents", note: "4 expiry dates" },
    { name: "Settings", href: "/settings", icon: "settings", note: "Look, home, money" },
  ],
}
