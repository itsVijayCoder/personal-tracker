import type { GalleryEntry } from "@/components/gallery/entry"
import { amount } from "@/components/patterns/amount.gallery"
import { animatedAmount } from "@/components/patterns/animated-amount.gallery"
import { areaDot } from "@/components/patterns/area-dot.gallery"
import { box } from "@/components/patterns/box.gallery"
import { buttonPair } from "@/components/patterns/button-pair.gallery"
import { choiceRow } from "@/components/patterns/choice-row.gallery"
import { formField } from "@/components/patterns/form-field.gallery"
import { icon } from "@/components/patterns/icon.gallery"
import { keyGrid } from "@/components/patterns/key-grid.gallery"
import { keypad } from "@/components/patterns/keypad.gallery"
import { listRow } from "@/components/patterns/list-row.gallery"
import { meter } from "@/components/patterns/meter.gallery"
import { pinPad } from "@/components/patterns/pin-pad.gallery"
import { rangeBar } from "@/components/patterns/range-bar.gallery"
import { responsiveSheet } from "@/components/patterns/responsive-sheet.gallery"
import { section } from "@/components/patterns/section.gallery"
import { settingRow } from "@/components/patterns/setting-row.gallery"
import { showMore } from "@/components/patterns/show-more.gallery"
import { splitBar } from "@/components/patterns/split-bar.gallery"
import { stepper } from "@/components/patterns/stepper.gallery"
import { undoToast } from "@/components/patterns/undo-toast.gallery"

/** Every pattern of docs/engineering/ui.md. A test finds the ones that are missing. */
export const entries: readonly GalleryEntry[] = [
  amount,
  animatedAmount,
  areaDot,
  box,
  buttonPair,
  choiceRow,
  formField,
  icon,
  keyGrid,
  keypad,
  listRow,
  meter,
  pinPad,
  rangeBar,
  responsiveSheet,
  section,
  settingRow,
  showMore,
  splitBar,
  stepper,
  undoToast,
]
