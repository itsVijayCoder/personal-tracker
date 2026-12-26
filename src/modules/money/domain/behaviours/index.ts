import { aside } from "./aside"
import type { Behaviour, BehaviourId } from "./behaviour"
import { card } from "./card"
import { loan } from "./loan"
import { spend } from "./spend"

export { startTypes } from "./start-types"
export type { AccountField, Behaviour, BehaviourId } from "./behaviour"

const byId: { readonly [K in BehaviourId]: Behaviour } = { spend, aside, card, loan }

export const behaviourOf = (id: BehaviourId): Behaviour => byId[id]

/** All of them, in the order in which they are offered. */
export const behaviours: readonly [Behaviour, ...Behaviour[]] = [spend, aside, card, loan]
