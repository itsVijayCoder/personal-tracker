import { useEntryScreen } from "@/client/stores/entry"
import { type MoneyLists, personCalled, personInput } from "@/modules/money/domain"
import { useSavePerson } from "@/modules/money/ui"
import { newId } from "@/shared/id"

/** Adds somebody halfway and chooses them. Somebody of that name who is there already is chosen. */
export function useAddPerson(lists: MoneyLists, onPick: (id: string) => void) {
  const save = useSavePerson()
  return (name: string): boolean => {
    const known = personCalled(name, lists)
    if (known !== undefined) {
      onPick(known.id)
      return true
    }
    const read = personInput.safeParse({ id: newId(), name })
    if (!read.success) {
      const words = read.error.issues[0]?.message ?? ""
      useEntryScreen.setState({ said: { words, wrong: true } })
      return false
    }
    save(read.data, { stored: () => undefined })
    onPick(read.data.id)
    return true
  }
}
