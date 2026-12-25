"use client"

import { useQuery } from "@tanstack/react-query"
import { reading } from "@/client/reading"
import { settingsContracts } from "../domain"

export const useSettings = () => useQuery(reading(settingsContracts.get, {}))
