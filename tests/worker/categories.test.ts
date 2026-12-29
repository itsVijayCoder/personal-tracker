import { beforeEach, describe, expect, it } from "vitest"
import type { CategoryInput } from "../../src/modules/money/domain"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  categoryOf,
  categoryRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { contextOf } from "../helpers/context"
import type { MoneyApp } from "../memory/money-app"
import { moneyWorlds, refusal } from "./money-worlds"

const food = categoryOf("Food")
const lunch = categoryRow("Lunch", { parentId: food.id })
const coffee = categoryRow("Coffee", { parentId: food.id, position: 1 })

const newCategory = (name: string, change: Partial<CategoryInput> = {}): CategoryInput => ({
  id: newId(),
  version: 0,
  kind: "out",
  name,
  icon: "pet",
  budget: null,
  smaller: [],
  ...change,
})
const inside = (...names: string[]) => names.map((name) => ({ id: idOf(name), name }))

describe.each(moneyWorlds)("categories in %s", (_, open) => {
  let app: MoneyApp

  beforeEach(async () => {
    app = await open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 0)],
      categories: [...startCategories, lunch, coffee],
      items: [
        itemRow("Canteen", { categoryId: lunch.id }),
        itemRow("Old canteen", { categoryId: lunch.id, status: "ended" }),
        itemRow("Rent", { categoryId: categoryOf("House").id }),
      ],
    })
  })

  const find = async (name: string) => {
    const found = (await app.lists()).categories.find((one) => one.name === name)
    if (found === undefined) throw new Error(`no category ${name}`)
    return found
  }
  /** The form as it opens for a category that is there. */
  const edit = async (
    name: string,
    change: Partial<CategoryInput> = {},
  ): Promise<CategoryInput> => {
    const { categories } = await app.lists()
    const { id, version, kind, icon } = await find(name)
    const smaller = categories
      .filter(({ parentId }) => parentId === id)
      .map((one) => ({ id: one.id, name: one.name }))
    return { id, version, kind, name, icon: icon ?? "food", budget: null, smaller, ...change }
  }
  const main = async (kind = "out") =>
    (await app.lists()).categories
      .filter((one) => one.kind === kind && one.parentId === null)
      .map(({ name }) => name)
  const within = async (name: string) =>
    (await app.lists()).categories
      .filter(({ parentId }) => parentId === idOf(name) || parentId === food.id)
      .map((one) => one.name)

  describe("a new one", () => {
    it("stands before Other, with the smaller ones inside it", async () => {
      const pets = newCategory("Pets", { id: idOf("Pets"), smaller: inside("Vet", "Toys") })
      const added = await app.saveCategory(pets)
      expect((await main()).slice(-3)).toEqual(["Health", "Pets", "Other"])
      expect(await find("Vet")).toMatchObject({ parentId: pets.id, kind: "out", icon: null })
      expect(await find("Pets")).toMatchObject({ icon: "pet", uses: 0, starter: null })

      await app.undo(added)
      expect((await main()).slice(-2)).toEqual(["Health", "Other"])
    })

    it("keeps the order when some were deleted before", async () => {
      for (const name of ["Groceries", "Bills", "Shopping"]) {
        const { id, version } = await find(name)
        await app.removeCategory({ id, version })
      }
      const there = await main()
      await app.saveCategory(newCategory("Pets"))
      expect(await main()).toEqual([...there.slice(0, -1), "Pets", "Other"])
    })

    it("for income stands before Other income", async () => {
      await app.saveCategory(newCategory("Rent received", { kind: "in", icon: "home" }))
      expect((await main("in")).slice(-2)).toEqual(["Rent received", "Other income"])
      expect(await main()).toHaveLength(10)
    })

    it("is one category when the request comes again", async () => {
      const pets = newCategory("Pets")
      await app.saveCategory(pets)
      expect(await app.saveCategory(pets)).toEqual({ changeId: null, moved: 0 })
    })

    it.each([
      ["out", "food "],
      ["in", "SALARY"],
    ] as const)("needs a name of its own among its kind: %s", async (kind, name) => {
      const taken = "You already have a category with that name."
      expect(await refusal(app.saveCategory(newCategory(name, { kind })))).toBe(taken)
      const other = kind === "in" ? "out" : "in"
      expect(await refusal(app.saveCategory(newCategory(name, { kind: other })))).toBe("stored")
    })
  })

  describe("smaller ones", () => {
    it("can have the name of their main one, and not that of each other", async () => {
      const twice = await edit("Food", { smaller: inside("Food", "Tea", " TEA") })
      expect(await refusal(app.saveCategory(twice))).toBe("Two smaller categories have one name.")
      expect(await refusal(app.saveCategory({ ...twice, smaller: inside("Food") }))).toBe("stored")
    })

    it("are renamed, added and put in order with their main one", async () => {
      const smaller = [...inside("Dinner"), { id: coffee.id, name: "Chai" }, ...inside("Lunch")]
      await app.saveCategory(await edit("Food", { smaller }))
      expect(await within("Food")).toEqual(["Dinner", "Chai", "Lunch"])
      expect(await find("Chai")).toMatchObject({ id: coffee.id })
    })

    it("can take the name of one that goes, but not swap names with one that stays", async () => {
      const swapped = [
        { id: lunch.id, name: "Coffee" },
        { id: coffee.id, name: "Lunch" },
      ]
      expect(await refusal(app.saveCategory(await edit("Food", { smaller: swapped })))).toBe(
        "Coffee is still the name of another one. Rename one at a time.",
      )
      await app.saveCategory(await edit("Food", { smaller: swapped.slice(0, 1) }))
      expect(await within("Food")).toEqual(["Coffee"])
    })

    it("leave what they hold in the main one when they go, and say how much", async () => {
      expect(await find("Lunch")).toMatchObject({ uses: 2 })
      const form = await edit("Food", { smaller: inside("Coffee") })
      const saved = await app.saveCategory(form)
      expect(saved).toMatchObject({ moved: 2 })
      expect(await within("Food")).toEqual(["Coffee"])
      expect(await find("Food")).toMatchObject({ uses: 2 })
      await app.undo(saved)
      expect(await find("Lunch")).toMatchObject({ uses: 2 })
    })

    it("take their entries to the main one, and Undo finds each of them again", async () => {
      const [spent, sipped] = [{ categoryId: lunch.id }, { categoryId: coffee.id }]
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank")],
        balanceChecks: [checkRow("Main bank", 0)],
        categories: [...startCategories, lunch, coffee],
        items: [itemRow("Canteen", spent)],
        transactions: [
          entryRow("Idli", spent),
          entryRow("Dosa", spent),
          entryRow("Filter coffee", sipped),
          entryRow("Dinner", { categoryId: food.id }),
          entryRow("Taxi", { categoryId: categoryOf("Travel").id }),
        ],
      })
      const placed = async () =>
        Object.fromEntries((await app.rows("transactions")).map((row) => [row.id, row.categoryId]))
      const before = await placed()

      const saved = await app.saveCategory(await edit("Food", { smaller: [] }))
      expect(saved).toMatchObject({ moved: 4 })
      expect(Object.values(await placed()).filter((id) => id === food.id)).toHaveLength(4)
      expect(await find("Food")).toMatchObject({ uses: 5 })
      // A device that still shows an old one must not store it as it was.
      expect(await app.rows("transactions")).toContainEqual(
        expect.objectContaining({ id: idOf("Idli"), version: 2, updatedAt: contextOf().now }),
      )

      await app.undo(saved)
      expect(await placed()).toEqual(before)
    })

    it("give back on Undo only what is still where it went", async () => {
      const spent = { categoryId: lunch.id }
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank")],
        balanceChecks: [checkRow("Main bank", 0)],
        categories: [...startCategories, lunch],
        transactions: [entryRow("Idli", spent), entryRow("Dosa", spent), entryRow("Vada", spent)],
      })
      const saved = await app.saveCategory(await edit("Food", { smaller: [] }))
      const rowOf = async (name: string) => {
        const row = (await app.rows("transactions")).find(({ id }) => id === idOf(name))
        if (row === undefined) throw new Error(`no entry ${name}`)
        return row
      }
      const [idli, dosa] = [await rowOf("Idli"), await rowOf("Dosa")]
      const travel = categoryOf("Travel").id
      await app.commit.commit(
        [
          {
            op: "update",
            table: "transactions",
            before: idli,
            after: { ...idli, categoryId: travel },
          },
          { op: "delete", table: "transactions", before: dosa },
        ],
        { label: "", undo: false },
        contextOf({ revision: await app.revision() }),
      )
      await app.undo(saved)
      expect(await rowOf("Idli")).toMatchObject({ categoryId: travel })
      expect(await rowOf("Vada")).toMatchObject({ categoryId: lunch.id })
      expect(await app.rows("transactions")).toHaveLength(2)
    })

    it("cannot have their own", async () => {
      const never = "A smaller category is changed inside its main one, and has none of its own."
      const { version } = await find("Lunch")
      const form = newCategory("Lunch", { id: lunch.id, version, smaller: inside("Soup") })
      expect(await refusal(app.saveCategory(form))).toBe(never)
      expect(await refusal(app.removeCategory({ id: lunch.id, version }))).toBe(never)
    })

    it.each([
      ["a main one", () => categoryOf("Travel").id],
      ["inside another one", () => lunch.id],
      ["the category itself", () => idOf("Pets")],
    ])("cannot be %s", async (_what, id) => {
      const smaller = [{ id: id(), name: "Trips" }]
      const pets = newCategory("Pets", { id: idOf("Pets"), smaller })
      expect(await refusal(app.saveCategory(pets))).toBe("That category is somewhere else already.")
    })

    it("are for expenses, and a category stays with its kind", async () => {
      const income = newCategory("Rent received", { kind: "in", smaller: inside("Flat") })
      expect(await refusal(app.saveCategory(income))).toBe(
        "Only expense categories have smaller ones.",
      )
      expect(await refusal(app.saveCategory(await edit("Food", { kind: "in", smaller: [] })))).toBe(
        "A category stays with expenses or with income.",
      )
    })
  })

  describe("removing one", () => {
    const remove = async (name: string) => {
      const { id, version } = await find(name)
      return app.removeCategory({ id, version })
    }

    it("deletes it when nothing uses it, with the smaller ones inside", async () => {
      await app.saveCategory(newCategory("Pets", { smaller: inside("Vet") }))
      const removed = await remove("Pets")
      expect(removed).toMatchObject({ deleted: true })
      expect((await app.lists()).categories).toHaveLength(19)
      await app.undo(removed)
      expect(await find("Vet")).toMatchObject({ version: 2 })
    })

    it("hides it when it is used, or one inside it is, and shows it again", async () => {
      for (const name of ["House", "Food"]) {
        expect(await remove(name)).toMatchObject({ deleted: false })
        const hidden = await find(name)
        expect(hidden).toMatchObject({ hidden: true })
        await app.showCategory(hidden)
        expect(await find(name)).toMatchObject({ hidden: false })
      }
      expect(await within("Food")).toEqual(["Lunch", "Coffee"])
    })

    it("hides it when an entry is in it, or in one inside it", async () => {
      app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank")],
        balanceChecks: [checkRow("Main bank", 0)],
        categories: [...startCategories, lunch],
        transactions: [
          entryRow("Idli", { categoryId: lunch.id }),
          entryRow("Taxi", { categoryId: categoryOf("Travel").id }),
        ],
      })
      expect(await remove("Food")).toMatchObject({ deleted: false })
      expect(await remove("Travel")).toMatchObject({ deleted: false })
      expect(await remove("House")).toMatchObject({ deleted: true })
      expect(await find("Travel")).toMatchObject({ hidden: true, uses: 1 })
    })

    it.each(["Other", "Other income"])("never takes %s, whatever it is called", async (name) => {
      await app.saveCategory(await edit(name, { name: "Everything else", smaller: [] }))
      expect(await refusal(remove("Everything else"))).toBe("Everything else always stays.")
    })

    it("leaves the name free, and then the hidden one cannot come back under it", async () => {
      await remove("House")
      const hidden = await find("House")
      await app.saveCategory(newCategory("House"))
      expect(await refusal(app.showCategory(hidden))).toBe(
        "You already have a category with that name. Rename that one first.",
      )
    })
  })

  it("are put in order, each kind on its own", async () => {
    const { categories } = await app.lists()
    const ids = categories.filter((one) => one.kind === "in").map(({ id }) => id)
    await app.reorder({ list: "in", ids: ids.toReversed() })
    expect((await main("in"))[0]).toBe("Other income")
    expect((await main())[0]).toBe("House")
  })
})
