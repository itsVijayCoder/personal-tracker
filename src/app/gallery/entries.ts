import type { GalleryEntry } from "@/components/gallery/entry"
import { amount } from "@/components/patterns/amount.gallery"
import { animatedAmount } from "@/components/patterns/animated-amount.gallery"
import { appShell } from "@/components/patterns/app-shell.gallery"
import { areaDot } from "@/components/patterns/area-dot.gallery"
import { box } from "@/components/patterns/box.gallery"
import { buttonPair } from "@/components/patterns/button-pair.gallery"
import { checkRow } from "@/components/patterns/check-row.gallery"
import { choiceRow } from "@/components/patterns/choice-row.gallery"
import { codeList } from "@/components/patterns/code-list.gallery"
import { colourRow } from "@/components/patterns/colour-row.gallery"
import { firstRun } from "@/components/patterns/first-run.gallery"
import { formField } from "@/components/patterns/form-field.gallery"
import { icon } from "@/components/patterns/icon.gallery"
import { iconGrid } from "@/components/patterns/icon-grid.gallery"
import { keyGrid } from "@/components/patterns/key-grid.gallery"
import { keypad } from "@/components/patterns/keypad.gallery"
import { listEditor } from "@/components/patterns/list-editor.gallery"
import { listRow } from "@/components/patterns/list-row.gallery"
import { meter } from "@/components/patterns/meter.gallery"
import { moreMenu } from "@/components/patterns/more-menu.gallery"
import { pageHeader } from "@/components/patterns/page-header.gallery"
import { pinPad } from "@/components/patterns/pin-pad.gallery"
import { rangeBar } from "@/components/patterns/range-bar.gallery"
import { responsiveSheet } from "@/components/patterns/responsive-sheet.gallery"
import { section } from "@/components/patterns/section.gallery"
import { settingRow } from "@/components/patterns/setting-row.gallery"
import { showMore } from "@/components/patterns/show-more.gallery"
import { sideNav } from "@/components/patterns/side-nav.gallery"
import { skyScreen } from "@/components/patterns/sky-screen.gallery"
import { splitBar } from "@/components/patterns/split-bar.gallery"
import { stepper } from "@/components/patterns/stepper.gallery"
import { tabBar } from "@/components/patterns/tab-bar.gallery"
import { undoToast } from "@/components/patterns/undo-toast.gallery"

/** Every pattern of docs/engineering/ui.md. A test finds the ones that are missing. */
export const entries: readonly GalleryEntry[] = [
  amount,
  animatedAmount,
  appShell,
  areaDot,
  box,
  buttonPair,
  checkRow,
  choiceRow,
  codeList,
  colourRow,
  firstRun,
  formField,
  icon,
  iconGrid,
  keyGrid,
  keypad,
  listEditor,
  listRow,
  meter,
  moreMenu,
  pageHeader,
  pinPad,
  rangeBar,
  responsiveSheet,
  section,
  settingRow,
  showMore,
  sideNav,
  skyScreen,
  splitBar,
  stepper,
  tabBar,
  undoToast,
]
