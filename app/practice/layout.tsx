import type { ReactNode } from "react"
import { connection } from "next/server"
import { PrivateFocus } from "@/components/private-focus"

export default async function PracticeLayout({
  children,
}: {
  children: ReactNode
}) {
  await connection()
  return process.env.LEXIPACE_PRIVATE_PREVIEW === "local-reconstruction" ? (
    <PrivateFocus />
  ) : (
    children
  )
}
