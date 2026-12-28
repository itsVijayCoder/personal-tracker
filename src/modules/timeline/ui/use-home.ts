"use client"

import { type Answer, useAnswerOfToday } from "@/client/use-answer"
import { type Home, timelineContracts } from "../domain"

export const useHome = (): Answer<Home> => useAnswerOfToday(timelineContracts.home, {})
