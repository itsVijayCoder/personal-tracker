import { PageHeader } from "@/components/patterns/page-header"
import { CategoryList } from "@/modules/money/ui"

export default function CategoriesPage() {
  return (
    <>
      <PageHeader title="Categories" back="/settings/money" />
      <CategoryList />
    </>
  )
}
