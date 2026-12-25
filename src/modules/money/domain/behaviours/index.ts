import { aside } from "./aside"
import type { Behaviour, BehaviourId } from "./behaviour"
import { card } from "./card"
import { loan } from "./loan"
import { spend } from "./spend"

export { startTypes } from "./start-types"
export type { AccountField, Behaviour, BehaviourId } from "./behaviour"

const behaviours: { readonly [K in BehaviourId]: Behaviour } = { spend, aside, card, loan }

export const behaviourOf = (id: BehaviourId): Behaviour => behaviours[id]
