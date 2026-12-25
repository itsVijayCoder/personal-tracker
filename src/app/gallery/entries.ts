import type { GalleryEntry } from "@/components/gallery/entry"
import { amount } from "@/components/patterns/amount.gallery"
import { animatedAmount } from "@/components/patterns/animated-amount.gallery"
import { buttonPair } from "@/components/patterns/button-pair.gallery"

/** Every pattern of docs/engineering/ui.md. A test finds the ones that are missing. */
export const entries: readonly GalleryEntry[] = [amount, animatedAmount, buttonPair]
