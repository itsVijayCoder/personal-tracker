"use client"

import { useQueryClient } from "@tanstack/react-query"
import { type ReactNode, useId, useState } from "react"
import { useAnswer } from "@/client/use-answer"
import { useNotice } from "@/client/stores/notice"
import { useSend } from "@/client/use-change"
import { AmountInput } from "@/components/patterns/amount-input"
import { Box } from "@/components/patterns/box"
import { ChoiceList } from "@/components/patterns/choice-list"
import { FirstRun } from "@/components/patterns/first-run"
import { FormField } from "@/components/patterns/form-field"
import { Button } from "@/components/ui/button"
import { behaviourOf, isCounted, mayBeUsual, zeroOrMore } from "@/modules/money/domain"
import { FirstAccount, OwnAccounts, useLists, WithLists } from "@/modules/money/ui"
import { timelineContracts } from "@/modules/timeline/domain"
import { AddRepeating } from "@/modules/timeline/ui"
import { readAmount } from "@/shared/money"
import { accessContracts, type MoneyStep, type MoneyStepInput } from "../domain"
import { DoorMessage } from "./door-message"
import { askState } from "./gate"

interface Finish {
  busy: boolean
  problem: string | undefined
  finish: (step: MoneyStepInput) => void
}

/**
 * Says that a step is done, behind everything that was added in it and may still be on its way.
 * Then the server says which one comes next.
 */
function useFinish(): Finish {
  const client = useQueryClient()
  const send = useSend()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const finish = (step: MoneyStepInput) => {
    setBusy(true)
    setProblem(undefined)
    send(
      accessContracts.finishMoneyStep,
      step,
      {
        update: () => undefined,
        message: ({ isTaken }) =>
          isTaken ? "" : "This step was done before, and what was chosen then stays as it was.",
      },
      {
        stored: (notice) => {
          if (notice.message !== "") useNotice.setState({ notice })
          void askState(client).then(() => {
            setBusy(false)
          })
        },
        refused: (why) => {
          setProblem(why)
          setBusy(false)
        },
      },
    )
  }
  return { busy, problem, finish }
}

interface StepProps {
  step: { now: number; of: number }
}

/** What goes on from a step. A form of the step has the id. */
function GoOn({
  busy,
  problem,
  form,
  onPress,
  children = "Continue",
}: Omit<Finish, "finish"> & { form?: string; onPress?: () => void; children?: ReactNode }) {
  return (
    <>
      <DoorMessage>{problem}</DoorMessage>
      <Button
        size="wide"
        disabled={busy}
        {...(form === undefined ? { onClick: onPress } : { type: "submit", form })}
      >
        {children}
      </Button>
    </>
  )
}

/** One bank account with what is in it, and then whatever else there is. */
function Accounts({ step }: StepProps) {
  const id = useId()
  const lists = useLists()
  const { finish, ...state } = useFinish()
  if (lists.is === "there" && lists.data.accounts.some((one) => !one.closed && isCounted(one))) {
    return (
      <FirstRun
        step={step}
        title="Anything else?"
        note="Cash and cards make the figure right. You can add them later too."
        foot={
          <GoOn
            {...state}
            onPress={() => {
              finish({ step: "accounts" })
            }}
          />
        }
      >
        <OwnAccounts lists={lists.data} />
      </FirstRun>
    )
  }
  return (
    <FirstRun
      step={step}
      title="Your bank account"
      note="Enter what you have right now. No need to add what you already spent today."
      foot={<GoOn {...state} busy={lists.is !== "there"} form={id} />}
    >
      <WithLists>{(known) => <FirstAccount id={id} lists={known} />}</WithLists>
    </FirstRun>
  )
}

/** What always stays, and when money comes. */
function CushionAndPayday({ step }: StepProps) {
  const figures = useAnswer(timelineContracts.moneySnapshot, {})
  const [typed, setTyped] = useState<string>()
  const [wrong, setWrong] = useState<string>()
  const { finish, ...state } = useFinish()
  const stored = figures.is === "there" ? figures.data.settings.cushion : null
  const goOn = () => {
    const read = zeroOrMore.safeParse(typed === undefined ? stored : readAmount(typed))
    setWrong(read.error?.issues[0]?.message)
    if (read.success) finish({ step: "income", cushion: read.data })
  }
  return (
    <FirstRun
      step={step}
      title="Cushion and payday"
      note="Safe to spend leaves the cushion alone, and lasts until your salary comes."
      foot={<GoOn {...state} busy={state.busy || stored === null} onPress={goOn} />}
    >
      {stored !== null && (
        <Box>
          <div className="py-4">
            <FormField
              label="Cushion"
              note="What you never want to go below. It can be 0."
              {...(wrong !== undefined && { error: wrong })}
            >
              <AmountInput typed={typed} stored={stored} onType={setTyped} />
            </FormField>
          </div>
        </Box>
      )}
      <AddRepeating
        kind="income"
        label="Add your salary"
        more="Add another income"
        note="Its amount and the day it comes"
      />
    </FirstRun>
  )
}

/** What the Add screen starts with. */
function PaidWithMost({ step }: StepProps) {
  const lists = useLists()
  const [chosen, setChosen] = useState<string>()
  const { finish, ...state } = useFinish()
  const accounts = lists.is === "there" ? lists.data.accounts.filter(mayBeUsual) : []
  const payAccountId = chosen ?? (lists.is === "there" ? lists.data.payAccountId : null)
  return (
    <FirstRun
      step={step}
      title="What do you pay with most?"
      note="A new expense starts with it. You can choose another one each time."
      foot={
        <GoOn
          {...state}
          busy={state.busy || payAccountId === null}
          onPress={() => {
            if (payAccountId !== null) finish({ step: "usual", payAccountId })
          }}
        />
      }
    >
      <WithLists>
        {(known) =>
          accounts.length === 0 ? (
            // The first account was undone meanwhile.
            <OwnAccounts lists={known} />
          ) : (
            <Box>
              <div className="py-4">
                <ChoiceList
                  label="What you pay with most"
                  value={payAccountId}
                  onChange={setChosen}
                  options={accounts.map(({ id, name, behaviour }) => ({
                    value: id,
                    label: name,
                    note: behaviourOf(behaviour).title,
                  }))}
                />
              </div>
            </Box>
          )
        }
      </WithLists>
    </FirstRun>
  )
}

/** What leaves by itself. */
function BillsAndMore({ step }: StepProps) {
  const { finish, ...state } = useFinish()
  return (
    <FirstRun
      step={step}
      title="Bills and subscriptions"
      note="Money for them is kept back before their day. You can add more at any time."
      foot={
        <GoOn
          {...state}
          onPress={() => {
            finish({ step: "bills" })
          }}
        >
          Finish
        </GoOn>
      }
    >
      <AddRepeating kind="bill" label="Add a bill" note="Rent, electricity, insurance" />
      <AddRepeating kind="subscription" label="Add a subscription" note="Films, music, storage" />
    </FirstRun>
  )
}

const screens: Record<MoneyStep, (props: StepProps) => ReactNode> = {
  accounts: Accounts,
  income: CushionAndPayday,
  usual: PaidWithMost,
  bills: BillsAndMore,
}

/** The steps about money. Each can be skipped but the first, and each is kept when it is done. */
export function MoneySteps({ missing, step }: StepProps & { missing: MoneyStep }) {
  const Screen = screens[missing]
  return <Screen step={step} />
}
