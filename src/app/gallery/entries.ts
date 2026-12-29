import type { GalleryEntry } from "@/components/gallery/entry"
import { accountPicker } from "@/components/patterns/account-picker.gallery"
import { addButton } from "@/components/patterns/add-button.gallery"
import { addName } from "@/components/patterns/add-name.gallery"
import { amountDisplay } from "@/components/patterns/amount-display.gallery"
import { amountInput } from "@/components/patterns/amount-input.gallery"
import { amount } from "@/components/patterns/amount.gallery"
import { animatedAmount } from "@/components/patterns/animated-amount.gallery"
import { appShell } from "@/components/patterns/app-shell.gallery"
import { areaDot } from "@/components/patterns/area-dot.gallery"
import { betweenArrows } from "@/components/patterns/between-arrows.gallery"
import { box } from "@/components/patterns/box.gallery"
import { buttonPair } from "@/components/patterns/button-pair.gallery"
import { categoryGrid } from "@/components/patterns/category-grid.gallery"
import { chartFrame } from "@/components/patterns/chart-frame.gallery"
import { checkRow } from "@/components/patterns/check-row.gallery"
import { chipRow } from "@/components/patterns/chip-row.gallery"
import { choiceList } from "@/components/patterns/choice-list.gallery"
import { choicePills } from "@/components/patterns/choice-pills.gallery"
import { choiceRow } from "@/components/patterns/choice-row.gallery"
import { codeList } from "@/components/patterns/code-list.gallery"
import { colourRow } from "@/components/patterns/colour-row.gallery"
import { dayPicker } from "@/components/patterns/day-picker.gallery"
import { decisionStack } from "@/components/patterns/decision-stack.gallery"
import { firstRun } from "@/components/patterns/first-run.gallery"
import { flatSky } from "@/components/patterns/flat-sky.gallery"
import { formField } from "@/components/patterns/form-field.gallery"
import { glanceTile } from "@/components/patterns/glance-tile.gallery"
import { horizon } from "@/components/patterns/horizon.gallery"
import { iconGrid } from "@/components/patterns/icon-grid.gallery"
import { icon } from "@/components/patterns/icon.gallery"
import { keyGrid } from "@/components/patterns/key-grid.gallery"
import { keypad } from "@/components/patterns/keypad.gallery"
import { lineInput } from "@/components/patterns/line-input.gallery"
import { listEditor } from "@/components/patterns/list-editor.gallery"
import { listRow } from "@/components/patterns/list-row.gallery"
import { meter } from "@/components/patterns/meter.gallery"
import { monthBars } from "@/components/patterns/month-bars.gallery"
import { moreButton } from "@/components/patterns/more-button.gallery"
import { moreMenu } from "@/components/patterns/more-menu.gallery"
import { nameChips } from "@/components/patterns/name-chips.gallery"
import { pageHeader } from "@/components/patterns/page-header.gallery"
import { pairedBars } from "@/components/patterns/paired-bars.gallery"
import { partsInSky } from "@/components/patterns/parts-in-sky.gallery"
import { panelChips } from "@/components/patterns/panel-chips.gallery"
import { pinPad } from "@/components/patterns/pin-pad.gallery"
import { quickActions } from "@/components/patterns/quick-actions.gallery"
import { rangeBar } from "@/components/patterns/range-bar.gallery"
import { responsiveSheet } from "@/components/patterns/responsive-sheet.gallery"
import { rowsLoading } from "@/components/patterns/rows-loading.gallery"
import { searchField } from "@/components/patterns/search-field.gallery"
import { section } from "@/components/patterns/section.gallery"
import { sectionLink } from "@/components/patterns/section-link.gallery"
import { settingRow } from "@/components/patterns/setting-row.gallery"
import { swatchRow } from "@/components/patterns/swatch-row.gallery"
import { lookPreview } from "@/components/patterns/look-preview.gallery"
import { sheetForm } from "@/components/patterns/sheet-form.gallery"
import { showMore } from "@/components/patterns/show-more.gallery"
import { sideNav } from "@/components/patterns/side-nav.gallery"
import { skyFigure } from "@/components/patterns/sky-figure.gallery"
import { skyFrame } from "@/components/patterns/sky-frame.gallery"
import { skyHeader } from "@/components/patterns/sky-header.gallery"
import { skyScreen } from "@/components/patterns/sky-screen.gallery"
import { skyline } from "@/components/patterns/skyline.gallery"
import { slider } from "@/components/patterns/slider.gallery"
import { splitBar } from "@/components/patterns/split-bar.gallery"
import { stepper } from "@/components/patterns/stepper.gallery"
import { swipeCard } from "@/components/patterns/swipe-card.gallery"
import { tabBar } from "@/components/patterns/tab-bar.gallery"
import { tryAgain } from "@/components/patterns/try-again.gallery"
import { transferSides } from "@/components/patterns/transfer-sides.gallery"
import { trendLine } from "@/components/patterns/trend-line.gallery"
import { undoToast } from "@/components/patterns/undo-toast.gallery"
import { walletStack } from "@/components/patterns/wallet-stack.gallery"

/** Every pattern of docs/engineering/ui.md. A test finds the ones that are missing. */
export const entries: readonly GalleryEntry[] = [
  accountPicker,
  addButton,
  addName,
  amount,
  amountDisplay,
  amountInput,
  animatedAmount,
  appShell,
  areaDot,
  betweenArrows,
  box,
  buttonPair,
  categoryGrid,
  chartFrame,
  checkRow,
  chipRow,
  choiceList,
  choicePills,
  choiceRow,
  codeList,
  colourRow,
  dayPicker,
  decisionStack,
  firstRun,
  flatSky,
  formField,
  glanceTile,
  horizon,
  icon,
  iconGrid,
  keyGrid,
  keypad,
  lineInput,
  listEditor,
  listRow,
  meter,
  monthBars,
  moreButton,
  moreMenu,
  nameChips,
  pageHeader,
  pairedBars,
  partsInSky,
  panelChips,
  pinPad,
  quickActions,
  rangeBar,
  responsiveSheet,
  rowsLoading,
  searchField,
  section,
  sectionLink,
  settingRow,
  swatchRow,
  lookPreview,
  sheetForm,
  showMore,
  sideNav,
  skyFigure,
  skyFrame,
  skyHeader,
  skyline,
  skyScreen,
  slider,
  splitBar,
  stepper,
  swipeCard,
  tabBar,
  transferSides,
  trendLine,
  tryAgain,
  undoToast,
  walletStack,
]
