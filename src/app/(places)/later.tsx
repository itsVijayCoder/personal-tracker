"use client"

import dynamic from "next/dynamic"

/* A page is there and can be used before this is, so its script is not part of a first load. */

export const LaterNotices = dynamic(() => import("./notices").then((file) => file.Notices), {
  ssr: false,
})
