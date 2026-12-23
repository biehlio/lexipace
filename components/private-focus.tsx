"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { NarratedPractice } from "@/components/narrated-practice"

export function PrivateFocus() {
  const pathname = usePathname()
  const search = useSearchParams()
  const router = useRouter()
  if (search.get("book") !== "alice") {
    return <NarratedPractice key="excerpt" />
  }
  return (
    <NarratedPractice
      key="alice"
      privatePreview
      aliceEditionUrl="/private-review/edition.json"
      focusRoute={pathname === "/practice/settings" ? "settings" : "reader"}
      onFocusExit={() => router.push("/")}
    />
  )
}
