"use client"

import { useEffect, useRef, useState } from "react"
import { call } from "@/client/api"
import { now, zoneHere } from "@/client/clock"
import { useNotice } from "@/client/stores/notice"
import { Box } from "@/components/patterns/box"
import { SettingRow } from "@/components/patterns/setting-row"
import { afterCheck, SheetProblem, useTask } from "@/modules/access/ui"
import { todayIn } from "@/shared/date"
import { asCsv, asJson, ownTables, settingsContracts } from "../domain"
import { gatherCopy } from "./gather-copy"
import { saveFile } from "./save-file"

interface Kind {
  title: string
  note: string
  value: string
  ready: string
  make: (signal: AbortSignal) => Promise<{ name: string; type: string; text: string }>
}

const today = () => todayIn(now(), zoneHere())

const kinds: Kind[] = [
  {
    title: "Save a spreadsheet",
    note: "All your entries, one on each line",
    value: "CSV",
    ready: "Your spreadsheet is ready",
    make: async (signal) => {
      const copy = await gatherCopy(["accounts", "categories", "transactions"], signal)
      return { name: `entries-${today()}.csv`, type: "text/csv", text: asCsv(copy) }
    },
  },
  {
    title: "Save a full copy",
    note: "Everything you keep here, in one file",
    value: "JSON",
    ready: "Your full copy is ready",
    make: async (signal) => {
      const text = asJson(await gatherCopy(ownTables, signal), now())
      return { name: `personal-tracker-${today()}.json`, type: "application/json", text }
    },
  },
]

/** Everything the owner has, as a file. Each file asks for the finger. */
export function CopyRows() {
  const { busy, problem, run } = useTask()
  const [chosen, setChosen] = useState<Kind>()
  const reading = useRef<AbortController>(null)
  useEffect(() => () => reading.current?.abort(), [])

  const save = async (kind: Kind) => {
    const { signal } = (reading.current = new AbortController())
    await afterCheck(() => call(settingsContracts.startExport, {}))
    const { name, type, text } = await kind.make(signal)
    signal.throwIfAborted()
    saveFile(name, type, text)
    useNotice.setState({ notice: { kind: "stored", message: kind.ready, onUndo: null } })
  }
  return (
    <>
      <Box>
        {kinds.map((kind) => (
          <SettingRow
            key={kind.title}
            title={kind.title}
            note={kind.note}
            value={busy && kind === chosen ? "Reading…" : kind.value}
            onPress={() => {
              // One file at a time: a new check would end the permission of the other.
              if (busy) return
              setChosen(kind)
              void run(() => save(kind))
            }}
          />
        ))}
      </Box>
      <p role="status" className="sr-only">
        {busy ? "Reading your data" : ""}
      </p>
      <SheetProblem>{problem}</SheetProblem>
      <p className="text-sm text-muted-foreground">
        Whoever has the file can read it, so keep it where only you can open it.
      </p>
    </>
  )
}
