"use client"

import { followInstall } from "@/client/stores/install"

// Not in an effect: the browser offers it once, and that can be before React is there.
if (typeof window !== "undefined") followInstall()

/** Has every page listen for the browser's offer to install the app. Draws nothing. */
export const InstallOffer = () => null
