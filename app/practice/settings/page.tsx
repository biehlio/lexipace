import { notFound } from "next/navigation"
import { connection } from "next/server"

// The parent layout owns the live reader and its settings.
export default async function SettingsPage() {
  await connection()
  if (process.env.LEXIPACE_PRIVATE_PREVIEW !== "local-reconstruction")
    notFound()
  return null
}
