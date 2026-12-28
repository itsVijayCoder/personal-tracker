import type { ComponentType } from "react"
import type { Glance } from "../../domain"
import { MoneyTile } from "./money-tile"

interface TileOfArea {
  id: string
  Tile: ComponentType<{ glance: Glance }>
}

/** The tiles of "At a glance", in order. An area joins with a file of its own and a line here. */
export const tiles: readonly TileOfArea[] = [{ id: "money", Tile: MoneyTile }]
