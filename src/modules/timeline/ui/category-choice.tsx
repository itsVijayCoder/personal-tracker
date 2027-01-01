"use client"

import { ChipRow } from "@/components/patterns/chip-row"
import { ChoicePills } from "@/components/patterns/choice-pills"
import { FormField } from "@/components/patterns/form-field"
import { type ListedCategory, shownCategories, smallerOf } from "@/modules/money/domain"

interface CategoryChoiceProps {
  kind: ListedCategory["kind"]
  categories: readonly ListedCategory[]
  value: string | null
  onChange: (id: string) => void
  error?: string
}

/** One category of a kind, and then a smaller one inside it. */
export function CategoryChoice({ kind, categories, value, onChange, error }: CategoryChoiceProps) {
  const picked = categories.find(({ id }) => id === value)
  const main = categories.find(({ id }) => id === picked?.parentId) ?? picked
  const all = shownCategories(categories).filter((one) => one.kind === kind)
  const smaller =
    main === undefined
      ? []
      : smallerOf(categories, main.id).filter(({ id, hidden }) => !hidden || id === picked?.id)
  return (
    <div>
      <FormField label="Category" {...(error !== undefined && { error })}>
        <ChoicePills
          label="Category"
          value={main?.id ?? null}
          onChange={onChange}
          options={[...all, ...(main && !all.includes(main) ? [main] : [])].map(
            ({ id, name, icon }) => ({ value: id, label: name, icon: icon ?? "other" }),
          )}
        />
      </FormField>
      {main !== undefined && smaller.length > 0 && (
        <ChipRow
          label={`Smaller categories of ${main.name}`}
          chips={smaller.map(({ id, name }) => ({ id, name }))}
          value={picked?.id ?? null}
          onPress={(id) => {
            onChange(id === picked?.id ? main.id : id)
          }}
        />
      )}
    </div>
  )
}
