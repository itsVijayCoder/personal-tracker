"use client"

import { type ComponentProps, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { useEntryScreen } from "@/client/stores/entry"
import { useAnswer, useKept, useMayChange } from "@/client/use-answer"
import { AmountDisplay } from "@/components/patterns/amount-display"
import { ChoiceRow } from "@/components/patterns/choice-row"
import { LineInput } from "@/components/patterns/line-input"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { dateText } from "@/components/text/day"
import { usePreferences } from "@/components/preferences/preferences"
import { Button } from "@/components/ui/button"
import { type BillAnswer, moneyContracts, type MoneyLists } from "@/modules/money/domain"
import { useLists } from "@/modules/money/ui"
import { type MoneySnapshot, timelineContracts } from "@/modules/timeline/domain"
import { newId } from "@/shared/id"
import { formatAmount } from "@/shared/money"
import {
  amountOf,
  askedOf,
  type Draft,
  type DraftAction,
  effectText,
  letsGo,
  missing,
  newDraft,
  reduceDraft,
  withoutBack,
  tooMuchPlanned,
  withDebt,
  withGoal,
} from "../../domain"
import { kinds } from "../kinds"
import { useSendEntry } from "../use-send-entry"
import { BeforeCheck } from "./before-check"
import { Categories } from "./categories"
import { LetGoSheet } from "./let-go-sheet"
import { mayComeBack } from "./back-on"
import { Panels, type PanelState } from "./panels"
import { Pays } from "./pays"
import { Transfer } from "./transfer"

/** Adds money that was spent, came in or was moved, or changes it, on one screen. */
export function MoneyForm() {
  const [listsNow, snapshotNow] = [
    useLists(),
    useAnswer(timelineContracts.moneySnapshot, {}),
  ] as const
  const lists = useKept(listsNow)
  const listsMayChange = useMayChange(moneyContracts.lists, {})
  const figuresMayChange = useMayChange(timelineContracts.moneySnapshot, {})
  // Which day it is stays known when the figures cannot be read again, and what was checked today.
  const kept = useKept(snapshotNow)
  if (lists === undefined || kept === undefined) {
    const failed = [listsNow, snapshotNow].find((answer) => answer.is === "failed")
    return failed?.is === "failed" ? (
      <TryAgain why={failed.why} onRetry={failed.retry} />
    ) : (
      <RowsLoading />
    )
  }
  return (
    <Money
      lists={lists}
      isOld={listsNow.is === "failed"}
      mayChange={listsMayChange || figuresMayChange}
      snapshot={kept}
      isUnknown={snapshotNow.is === "failed"}
    />
  )
}

interface MoneyProps {
  lists: MoneyLists
  /** They could not be read again, so no balance in them is shown. */
  isOld: boolean
  /** They are being read again, so no balance in them is put into an entry. */
  mayChange: boolean
  snapshot: MoneySnapshot
  /** The figures could not be read again, so what an entry does to them cannot be said. */
  isUnknown: boolean
}

function Money({ lists, isOld, mayChange, snapshot, isUnknown }: MoneyProps) {
  const { today } = snapshot
  const { open: isOpen, draft: now, mode, saving, unanswered, said } = useEntryScreen()
  const [id] = useState(newId)
  // What was sent stays as it was until an answer says what became of it.
  const filledIn = (draft: Draft) => {
    if (saving || unanswered !== null) return draft
    const figures = isOld || mayChange || isUnknown ? null : { lists, snapshot }
    return withoutBack(withGoal(withDebt(draft, figures), { lists, snapshot }), lists)
  }
  // While the sheet goes away, it still shows what was on it.
  const [last, setLast] = useState({ of: now, shown: now })
  const followed = now && filledIn(now)
  const isNew =
    now !== last.of ||
    followed?.keypad.written !== last.shown?.keypad.written ||
    followed?.goalId !== last.shown?.goalId
  if (isOpen && isNew) setLast({ of: now, shown: followed })
  const draft = (isOpen ? followed : last.shown) ?? newDraft({ id, mode, today }, lists)
  const [open, setOpen] = useState<PanelState["open"]>(null)
  const [typedDay, setTypedDay] = useState<string>()
  const [typedBack, setTypedBack] = useState<string>()
  const panel: PanelState = {
    ...{ open, setOpen, space: useId() },
    day: { typed: typedDay, onType: setTypedDay },
    back: { typed: typedBack, onType: setTypedBack },
  }
  const { hidden } = usePreferences()
  const write = useWriteAmount()
  const { save, remove } = useSendEntry()
  const form = useRef<HTMLDivElement>(null)
  const foot = useRef<HTMLDivElement>(null)
  // After each drawing, as other words on Save can take a line more, and a panel that opens then
  // goes by where that row begins.
  useLayoutEffect(() => keepClear(foot.current))

  const change = (action: DraftAction) => {
    // Two keys can come before the next drawing, so each starts from what is stored.
    useEntryScreen.setState((now) =>
      now.saving
        ? now
        : { draft: reduceDraft(filledIn(now.draft ?? draft), action, lists), said: null },
    )
  }
  const focusAmount = () => {
    form.current?.querySelector<HTMLElement>("[role=textbox]")?.focus({ preventScroll: true })
  }
  useEffect(() => {
    // A frame later the sheet knows which button opened it, and gives the focus back there.
    const frame = requestAnimationFrame(focusAmount)
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [])

  // A day that is half-typed would be saved as the one before it.
  const isDayOpen =
    (open?.id === "when" && typedDay !== undefined) ||
    (open?.id === "back" && typedBack !== undefined && mayComeBack(draft, lists, today) !== null)
  const asked = askedOf(draft, snapshot)
  const need =
    missing(draft, lists, today) ??
    (unanswered === null ? tooMuchPlanned(draft, { lists, snapshot }, write) : null) ??
    (isDayOpen ? "Choose a day" : asked.isAsking ? "Say what it pays" : null) ??
    // Of what was sent, the last try has to be asked about first.
    (asked.answered !== null && asked.answered !== "stored" && unanswered === null
      ? "Nothing to save"
      : null)
  const isReady = need === null && !saving
  const letGo = useSheet<{ name: string; isIncome: boolean; go: (bill: BillAnswer) => void }>()
  const about = { lists, snapshot }
  const send = (then: "close" | "next") => {
    // Two taps can come before the next drawing.
    if (!isReady || useEntryScreen.getState().saving) return
    const paid = letsGo(draft, snapshot, { isDeleted: false })
    if (paid !== null)
      letGo.show({
        ...paid,
        go: (bill) => {
          save(draft, { ...about, then, bill })
        },
      })
    else save(draft, { ...about, then })
    if (then === "next") focusAmount()
  }

  const erase = () => {
    if (useEntryScreen.getState().saving) return
    const paid = letsGo(draft, snapshot, { isDeleted: true })
    if (paid !== null)
      letGo.show({
        ...paid,
        go: (bill) => {
          remove(draft, { ...about, bill })
        },
      })
    else remove(draft, about)
  }

  const { amount } = amountOf(draft.keypad)
  // What somebody types they see. What the app fills in is as private as where it came from.
  const isConcealed = hidden && draft.filled
  // What was said with amounts in it goes with them.
  const isTooOpen = hidden && said?.hidden === false
  const effect =
    unanswered !== null && !saving
      ? // The figures may include it already.
        "The last try may have worked. Try again to be sure."
      : isUnknown
        ? need === null
          ? "What is safe to spend cannot be worked out now."
          : ""
        : effectText(snapshot, draft, lists, {
            amount: write,
            day: (date) => dateText(date, today),
          })
  const questions = (
    <>
      {/* What was sent is not known to be open any more, so only what has to be said is asked. */}
      {(unanswered === null || asked.isAsking) && <Pays {...{ asked, amount, today, change }} />}
      <BeforeCheck {...{ draft, lists, snapshot, change }} />
    </>
  )
  return (
    <div
      ref={form}
      className="flex min-h-full flex-1 flex-col pair:grid pair:flex-none pair:grid-cols-[minmax(0,1fr)_20rem] pair:grid-rows-[repeat(4,auto)_1fr] pair:gap-x-6.5 pair:pt-5.5"
    >
      <Right>
        <ChoiceRow
          label="Kind"
          value={draft.mode === "back" ? "in" : draft.mode}
          onChange={(chosen) => {
            setOpen(null)
            change({ do: "mode", mode: chosen })
          }}
          options={kinds.map(({ value, label }) => ({ value, label }))}
        />
      </Right>
      <Right className="px-0.5 pt-2 short:pt-1">
        <AmountDisplay
          written={draft.keypad.written}
          amount={amount}
          isHidden={isConcealed}
          onEnter={() => {
            send("close")
          }}
          wrong={said?.wrong === true ? said.words : undefined}
        >
          {said === null || isTooOpen ? effect : said.words}
        </AmountDisplay>
        <LineInput
          icon="edit"
          label="Note"
          placeholder="Add a note"
          maxLength={120}
          enterKeyHint="done"
          value={draft.note}
          onValueChange={(note) => {
            change({ do: "note", note })
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return
            event.preventDefault()
            focusAmount()
          }}
        />
      </Right>
      {draft.mode === "move" ? (
        <Transfer {...{ draft, lists, snapshot, isOld, change, panel }} />
      ) : (
        // A name that is half-typed belongs to one category.
        <Categories key={draft.mode === "out" ? "out" : "in"} {...{ draft, lists, change }} />
      )}
      <Right className="pb-1">
        {/* Its day decides which bill a transfer can pay, so that is in sight above the questions. */}
        {draft.mode !== "move" && questions}
        <Panels {...{ draft, lists, isOld, change, today, panel }}>
          {draft.mode === "move" && questions}
        </Panels>
      </Right>
      <Right
        ref={foot}
        className="sticky bottom-0 mt-auto flex flex-wrap gap-2 bg-popover pt-0.5 pb-[calc(6px+var(--safe-bottom))] *:scroll-mb-[calc(-1*var(--foot,0px))] pair:pb-6"
      >
        <Button
          variant={draft.editing === null ? "secondary" : "destructive"}
          className="min-h-12.5 flex-[1_1_7rem] px-2 short:min-h-11.5"
          disabled={draft.editing === null ? !isReady : saving}
          onClick={() => {
            if (draft.editing === null) send("next")
            else erase()
          }}
        >
          {draft.editing === null ? "Save and next" : "Delete"}
        </Button>
        <SaveButton
          need={need}
          isChange={draft.editing !== null}
          amount={isConcealed ? null : amount}
          disabled={!isReady}
          onPress={() => {
            send("close")
          }}
        />
      </Right>
      <LetGoSheet sheet={letGo} />
    </div>
  )
}

/** A part that stands beside the categories where there is room for two columns. */
const Right = ({ className = "", ...props }: ComponentProps<"div">) => (
  <div className={`shrink-0 pair:col-start-2 ${className}`} {...props} />
)

/**
 * Lets the sheet scroll nothing under the row that stays at its end, however high that is, and
 * leaves room for the line around what has the focus.
 */
function keepClear(foot: HTMLElement | null) {
  const sheet = foot?.closest<HTMLElement>('[data-slot="drawer-content"]')
  if (foot === null || sheet === null || sheet === undefined) return
  const measure = () => {
    sheet.style.setProperty("--foot", `${foot.offsetHeight + 4}px`)
    sheet.style.scrollPaddingBlock = "4px var(--foot)"
  }
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(foot)
  return () => {
    observer.disconnect()
    sheet.style.removeProperty("--foot")
    sheet.style.removeProperty("scroll-padding-block")
  }
}

interface SaveButtonProps {
  need: string | null
  isChange: boolean
  /** Null when it is not to be seen. */
  amount: number | null
  disabled: boolean
  onPress: () => void
}

/** Says what it will save, or what is missing before it can. */
function SaveButton({ need, isChange, amount, disabled, onPress }: SaveButtonProps) {
  const { sign, grouping } = usePreferences()
  return (
    <Button
      className="min-h-12.5 flex-[1.35_1_9rem] px-2 short:min-h-11.5"
      disabled={disabled}
      onClick={onPress}
    >
      {need ??
        (isChange
          ? "Save changes"
          : amount === null
            ? "Save entry"
            : `Save ${formatAmount(amount, { sign, grouping })}`)}
    </Button>
  )
}
