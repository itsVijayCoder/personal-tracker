"use client"

import { openEntry } from "@/client/stores/entry"
import { AddButton } from "@/components/patterns/add-button"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow, RowMark } from "@/components/patterns/list-row"
import { Section } from "@/components/patterns/section"
import { ShowMore } from "@/components/patterns/show-more"
import { usePreferences } from "@/components/preferences/preferences"
import { plainDayText } from "@/components/text/day"
import { type MoneySnapshot, type OpenPerson, openPeople } from "../domain"

/** Who owes you and whom you owe, each a page of their own. */
export function People({ snapshot }: { snapshot: MoneySnapshot }) {
  const { hidden } = usePreferences()
  const people = openPeople(snapshot)
  const noteOf = ({ balance, due }: OpenPerson): string | undefined => {
    const day = due === null ? null : plainDayText(due, snapshot.today)
    const when =
      day === null ? null : due !== null && due < snapshot.today ? `was due ${day}` : `due ${day}`
    // While it is hidden, not even which way it goes.
    if (hidden) return when === null ? undefined : `${when.charAt(0).toUpperCase()}${when.slice(1)}`
    return [balance > 0 ? "Owes you" : "You owe them", when]
      .filter((part) => part !== null)
      .join(", ")
  }
  return (
    <Section
      title="Lent and borrowed"
      action={
        <AddButton
          label="Add"
          name="Add what you lend or borrow"
          onPress={() => {
            openEntry("move")
          }}
        />
      }
    >
      <Box>
        {people.length === 0 ? (
          <p className="py-3 text-sm text-muted-foreground">Nobody owes anybody.</p>
        ) : (
          <ShowMore items={people}>
            {(person) => (
              <ListRow
                lead={<RowMark name="person" />}
                title={person.name}
                note={noteOf(person)}
                value={<Amount value={person.balance} sign={hidden ? "never" : "always"} />}
                href={`/money/person?id=${person.id}`}
              />
            )}
          </ShowMore>
        )}
      </Box>
    </Section>
  )
}
