"use client"

import dynamic from "next/dynamic"

/* Hardly ever needed, so these are not part of what every page loads. The sky is there meanwhile. */

export const RecoverScreen = dynamic(
  () => import("./recover-screen").then((file) => file.RecoverScreen),
  { ssr: false },
)
export const SetUpScreen = dynamic(
  () => import("./set-up-screen").then((file) => file.SetUpScreen),
  { ssr: false },
)
export const SignInScreen = dynamic(
  () => import("./sign-in-screen").then((file) => file.SignInScreen),
  { ssr: false },
)
