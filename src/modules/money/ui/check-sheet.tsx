"use client"

import { useEffect, useRef, useState } from "react"
import { now } from "@/client/clock"
import { useNotice } from "@/client/stores/notice"
import { useAnswerOfToday, useKept } from "@/client/use-answer"
import { useChange } from "@/client/use-change"
import { AmountInput } from "@/components/patterns/amount-input"
import { ChoiceRow } from "@/components/patterns/choice-row"
import { FormField } from "@/components/patterns/form-field"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { RowShapes } from "@/components/patterns/rows-loading"
import { SettingRow } from "@/components/patterns/setting-row"
import { SheetForm } from "@/components/patterns/sheet-form"
import { TryAgain } from "@/components/patterns/try-again"
import type { Sheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { plainDayText } from "@/components/text/day"
import { type MoneySnapshot, timelineContracts } from "@/modules/timeline/domain"
import { newId } from "@/shared/id"
import type { Paise } from "@/shared/money"
import { behaviourOf, type CheckInput, type ListedAccount, moneyContracts } from "../domain"
import { AskingGoals } from "./asking-goals"
import { BeforeCheckRow } from "./before-check-row"
import { moreOrLess } from "./change-text"
import { type CheckDraft, checkForm, startCheck } from "./check-form"
import { useSettled } from "./use-settled"

interface CheckSheetProps {
  sheet: Sheet<ListedAccount>
  /** Cash is counted, everything else is read somewhere. */
  isCash: boolean
}

/** Takes the real figure of an account, and asks what it may not agree with. */
export function CheckSheet({ sheet, isCash }: CheckSheetProps) {
  const { about: account, times, open, onOpenChange } = sheet
  const write = useWriteAmount()
  const home = useAnswerOfToday(timelineContracts.home, {})
  const snapshot = useKept(home)?.snapshot
  if (account === undefined) return null
  const { id: accountId, name } = account
  const { owes } = behaviourOf(account.behaviour)
  const title = isCash
    ? "How much cash do you have?"
    : owes
      ? `What do you owe on ${name}?`
      : `What does ${name} show?`
  // Before anything is typed, this is what the app thinks.
  const thinks =
    home.is === "there" &&
    checkForm(home.data.snapshot, { accountId, owes }, startCheck(""), now()).expected
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      {...(thinks !== false && {
        description: `The app thinks ${write(owes ? 0 - thinks : thinks)}.`,
      })}
    >
      {home.is === "failed" && <TryAgain why={home.why} onRetry={home.retry} />}
      {snapshot !== undefined ? (
        // Out of sight it keeps what is typed, and its figures are not shown as if they were right.
        <div hidden={home.is === "failed"}>
          <CheckForm key={times} {...{ account, owes, snapshot, open }} onDone={onOpenChange} />
          <AskingGoals isOpen={open} />
        </div>
      ) : (
        home.is === "loading" && <RowShapes />
      )}
    </ResponsiveSheet>
  )
}

interface CheckFormProps {
  account: ListedAccount
  owes: boolean
  snapshot: MoneySnapshot
  open: boolean
  onDone: (open: false) => void
}

function CheckForm({ account, owes, snapshot, open, onDone }: CheckFormProps) {
  const { id: accountId, name } = account
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const [draft, setDraft] = useState(() => startCheck(newId()))
  const [tried, setTried] = useState(false)
  const { sent, refusal, send, forget } = useSendCheck({ name, owes, open, onDone })
  const change = (part: Partial<CheckDraft>) => {
    setDraft((before) => ({ ...before, ...part }))
    forget()
  }

  // Rows would come and go with every digit.
  const settled = useSettled(draft.figure, 500)
  const formOf = (figure: string) =>
    checkForm(snapshot, { accountId, owes }, { ...draft, figure }, now())
  const form = formOf(tried ? draft.figure : settled)
  const { rows, problem, gap, offered } = form
  const { today } = snapshot
  const isLost = sent?.isLost === true
  return (
    <SheetForm
      save={sent === null ? "Save amount" : isLost ? "Try again" : "Saving…"}
      isHeld={sent !== null}
      onSave={() => {
        if (sent !== null) {
          // Nobody knows what became of it. The very same again is stored once.
          if (isLost) send(sent.input)
          return
        }
        setTried(true)
        const { input } = formOf(draft.figure)
        if (input !== null) send(input)
      }}
    >
      <FormField label="Amount" {...(tried && problem !== null && { error: problem })}>
        <AmountInput
          typed={draft.figure}
          onType={(figure) => {
            change({ figure })
          }}
        />
      </FormField>
      {(rows.length > 0 || offered !== null) && (
        <div className="divide-y divide-border">
          {rows.map(({ key, of, name: what, due, amount, comesIn, answer, other }) => {
            const question =
              of === "bill" || (owes && comesIn)
                ? "Has this been paid?"
                : comesIn
                  ? "Is this already in?"
                  : "Has this gone out?"
            const title = of === "bill" ? `${what} bill` : what
            const day = due === today ? "today" : plainDayText(due, today)
            return (
              <div key={key}>
                <YesOrNo
                  title={title}
                  note={`${write(amount)}, due ${day}. ${question}`}
                  label={`${title}. ${question}`}
                  value={answer}
                  isMissing={tried && problem === null && answer === null}
                  onChange={(happened) => {
                    change({ happened: { ...draft.happened, [key]: happened } })
                  }}
                />
                {other !== null && (
                  <BeforeCheckRow
                    name={other.name}
                    value={other.before}
                    onChange={(before) => {
                      change({ before: { ...draft.before, [key]: before } })
                    }}
                  />
                )}
              </div>
            )
          })}
          {offered !== null && (
            <YesOrNo
              title={`Did you take out ${write(offered.amount)} in cash?`}
              note={`${offered.name} is short of it.`}
              label={`Did you take out ${write(offered.amount)} in cash?`}
              value={offered.answer}
              isMissing={tried && offered.mustAnswer}
              onChange={(yes) => {
                const { accountId: cash, amount } = offered
                change({ withdrawal: { yes, accountId: cash, amount } })
              }}
            />
          )}
        </div>
      )}
      {refusal !== null && (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {refusal}
        </p>
      )}
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {isLost
          ? "The last try may have worked. Try again to be sure."
          : gap !== null && differenceText(gap, owes, { write, hidden })}
      </p>
    </SheetForm>
  )
}

/** What nobody could explain. More that is owed is less money. */
function differenceText(
  gap: Paise,
  owes: boolean,
  { write, hidden }: { write: (amount: Paise) => string; hidden: boolean },
): string {
  if (gap === 0) return "They match."
  const how = `${moreOrLess(owes ? 0 - gap : gap, hidden)}${owes ? " owed" : ""}`
  return `${write(Math.abs(gap))} ${how} than the app thought. Saving uses your figure.`
}

const answers = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
] as const

interface YesOrNoProps {
  title: string
  note: string
  /** The whole question, for whoever hears it alone. */
  label: string
  value: boolean | null
  isMissing: boolean
  onChange: (value: boolean) => void
}

const YesOrNo = ({ title, note, label, value, isMissing, onChange }: YesOrNoProps) => (
  <SettingRow
    title={title}
    note={note}
    error={isMissing ? "Say yes or no." : undefined}
    control={
      <ChoiceRow
        label={label}
        value={value === null ? null : value ? "yes" : "no"}
        onChange={(chosen) => {
          onChange(chosen === "yes")
        }}
        options={answers}
      />
    }
  />
)

/** Sends a check, and keeps what was sent until an answer says what became of it. */
function useSendCheck({
  name,
  owes,
  open,
  onDone,
}: Pick<CheckFormProps, "owes" | "open" | "onDone"> & { name: string }) {
  const write = useWriteAmount()
  const [sent, setSent] = useState<{ input: CheckInput; isLost: boolean } | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const isOpen = useRef(open)
  useEffect(() => {
    isOpen.current = open
    return () => {
      isOpen.current = false
    }
  }, [open])
  const { mutate } = useChange(moneyContracts.checkBalance, {
    // What it changes besides is for the server to say.
    update: () => undefined,
    message: ({ reopened }, { amount }) =>
      [
        `${name} updated to ${write(owes ? 0 - amount : amount)}`,
        ...reopened.map((one) => `${one} is open again`),
      ].join(". "),
  })
  const send = (input: CheckInput) => {
    setSent({ input, isLost: false })
    setRefusal(null)
    mutate(input, {
      stored: (notice) => {
        useNotice.setState({ notice })
        if (isOpen.current) onDone(false)
      },
      refused: (why, { mayBeStored }) => {
        setSent(mayBeStored ? { input, isLost: true } : null)
        setRefusal(why)
        if (isOpen.current) return
        const onRetry = () => {
          mutate(input)
        }
        useNotice.setState({
          notice: { kind: "refused", message: why, onRetry: mayBeStored ? onRetry : null },
        })
      },
    })
  }
  const forget = () => {
    setRefusal(null)
  }
  return { sent, refusal, send, forget }
}
