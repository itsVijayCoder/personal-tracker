import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { type AccessWorld, inD1, inMemory } from "./access-worlds"
import { deviceRow, pinRow } from "../fixtures/access"
import { contextOf } from "../helpers/context"

const now = 1_000_000_000
const phone = deviceRow("phone", { unlockedAt: now, lastTouchAt: now, lastReportAt: now })
const laptop = deviceRow("laptop", { unlockedAt: now, lastTouchAt: now, lastReportAt: now })
const pin = pinRow({ hash: "right" })

describe.each([
  ["D1", inD1],
  ["memory", inMemory],
])("the access store in %s", (_, open) => {
  let world: AccessWorld
  const device = async (id = phone.id) => (await world.rows("devices")).find((one) => one.id === id)
  const start = async (different: Partial<typeof phone>) => {
    world = await open({ devices: [{ ...phone, ...different }, laptop], pins: [pin] })
  }

  beforeEach(() => start({}))

  describe("counting a try", () => {
    it("allows five of six that come at the same moment", async () => {
      const tries = await Promise.all(
        Array.from({ length: 6 }, () => world.store.countTry(phone.id)),
      )
      expect(tries.filter(({ allowed }) => allowed)).toHaveLength(5)
      expect(tries.map(({ left }) => left).sort()).toEqual([0, 0, 1, 2, 3, 4])
      expect(await device()).toMatchObject({ wrongPins: 5 })
    })

    it("counts for one device alone", async () => {
      await world.store.countTry(phone.id)
      expect(await device(laptop.id)).toEqual(laptop)
    })

    it("allows none to a device that is gone", async () => {
      expect(await world.store.countTry("nobody")).toEqual({ allowed: false, left: 0 })
    })
  })

  describe("unlocking with the MPIN", () => {
    const later = now + 60_000
    const locked = { unlockedAt: null, wrongPins: 3 }

    it("opens the device, clears the tries and starts its 90 days again", async () => {
      await start(locked)
      expect(await world.store.unlockWithPin(phone.id, "right", later)).toBe(true)
      expect(await device()).toEqual({
        ...phone,
        unlockedAt: later,
        lastTouchAt: later,
        lastReportAt: later,
        wrongPins: 0,
        expiresAt: later + 90 * 86_400_000,
      })
      expect(await device(laptop.id)).toEqual(laptop)
    })

    it("does nothing once the stored MPIN is another one, or gone", async () => {
      await start(locked)
      expect(await world.store.unlockWithPin(phone.id, "old", later)).toBe(false)
      world = await open({ devices: [{ ...phone, ...locked }] })
      expect(await world.store.unlockWithPin(phone.id, "right", later)).toBe(false)
      expect(await device()).toEqual({ ...phone, ...locked })
    })
  })

  describe("locking", () => {
    it("locks one device", async () => {
      await world.store.lock(phone.id)
      expect(await device()).toEqual({ ...phone, unlockedAt: null })
      expect(await device(laptop.id)).toEqual(laptop)
    })
  })

  describe("a touch report", () => {
    const at = { touch: now + 20_000, report: now + 30_000 }

    it("moves both times of a device that is still unlocked", async () => {
      expect(await world.store.reportTouch(phone.id, at, now)).toBe(true)
      expect(await device()).toEqual({ ...phone, lastTouchAt: at.touch, lastReportAt: at.report })
    })

    it("changes nothing on a device that is locked by then", async () => {
      await world.store.lock(phone.id)
      const before = await device()
      expect(await world.store.reportTouch(phone.id, at, now)).toBe(false)
      expect(await device()).toEqual(before)
    })

    it("changes nothing when the device was locked and unlocked again since", async () => {
      await world.store.lock(phone.id)
      await world.store.unlockWithPin(phone.id, "right", now + 1000)
      const before = await device()
      expect(await world.store.reportTouch(phone.id, at, now)).toBe(false)
      expect(await device()).toEqual(before)
    })

    it.each([
      ["negative", { touch: -1, report: now }],
      ["in the future", { touch: now + 1, report: now }],
    ])("is refused when the touch is %s", async (_when, wrong) => {
      expect(await world.store.reportTouch(phone.id, wrong, now)).toBe(false)
      expect(await device()).toEqual(phone)
    })

    it("never moves a time back when an older one arrives later", async () => {
      await world.store.reportTouch(phone.id, at, now)
      expect(await world.store.reportTouch(phone.id, { touch: now, report: now }, now)).toBe(true)
      expect(await device()).toMatchObject({ lastTouchAt: at.touch, lastReportAt: at.report })
    })
  })

  it("does not raise the revision, so nothing that is saved meanwhile is busy", async () => {
    await world.store.countTry(phone.id)
    await world.store.unlockWithPin(phone.id, "right", now)
    await world.store.reportTouch(phone.id, { touch: now, report: now }, now)
    await world.store.lock(phone.id)
    expect(await world.revision()).toBe(0)
    const [before] = await world.rows("settings")
    if (before === undefined) throw new Error("no settings")
    const change = { op: "update", table: "settings", before, after: before } as const
    await world.commit.commit([change], { label: "", undo: false }, contextOf())
    expect(await world.revision()).toBe(1)
  })
})

describe("the tables of access", () => {
  const run = (sql: string) => env.DB.prepare(sql).run()
  beforeEach(() => inD1({ devices: [phone] }))

  it("hold one owner and one MPIN", async () => {
    await expect(run("INSERT INTO owner (id) VALUES ('second')")).rejects.toThrow(/CHECK/)
    await expect(
      run("INSERT INTO pins (id, hash, salt) VALUES ('second', 'h', 's')"),
    ).rejects.toThrow(/CHECK/)
  })

  it.each([
    ["fresh", "NULL"],
    ["export", "NULL"],
    ["set-up", "'phone'"],
    ["recovery", "NULL"],
    ["other", "'phone'"],
  ])("refuse a grant of the kind %s for the device %s", async (kind, device) => {
    const row = `('g', 'h', '${kind}', ${device}, 1)`
    await expect(
      run(`INSERT INTO grants (id, token_hash, kind, device_id, expires_at) VALUES ${row}`),
    ).rejects.toThrow(/CHECK/)
  })

  it("lose the grants of a device together with the device", async () => {
    await run(
      "INSERT INTO grants (id, token_hash, kind, device_id, expires_at) VALUES ('g', 'h', 'fresh', 'phone', 1)",
    )
    await run("DELETE FROM devices")
    expect((await env.DB.prepare("SELECT * FROM grants").all()).results).toEqual([])
  })
})
