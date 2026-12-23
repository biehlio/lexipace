import type { Metadata } from "next"
import { BookOpen } from "lucide-react"
import { connection } from "next/server"
import { PrivatePreviewLanding } from "@/components/private-preview-landing"
import { BookCatalog } from "@/components/book-catalog"
import { ThemeToggle } from "@/components/theme-toggle"

export const metadata: Metadata = {
  title: "Lexipace — Book typing practice",
  description:
    "A preview of Lexipace’s book catalog for narrated typing practice.",
}

export default async function Page() {
  await connection()
  if (process.env.LEXIPACE_PRIVATE_PREVIEW === "local-reconstruction")
    return <PrivatePreviewLanding />
  return (
    <div
      data-lexipace="landing"
      className="mx-auto flex min-h-svh w-full max-w-5xl flex-col px-5 sm:px-12"
    >
      <a href="#main-content" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <header className="flex items-center justify-between py-4">
        <div className="flex items-center gap-2">
          <BookOpen className="size-5" aria-hidden="true" />
          <span className="font-heading font-medium">Lexipace</span>
        </div>
        <ThemeToggle />
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-col gap-12 pb-16 sm:gap-16"
      >
        <section
          aria-labelledby="intro-heading"
          className="flex max-w-2xl flex-col gap-4 pt-12 sm:pt-16"
        >
          <h1
            id="intro-heading"
            className="font-heading text-3xl font-medium tracking-tight sm:text-4xl"
          >
            Typing practice, one book at a time.
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
            Read a story as you type, with narrated passages to listen back to.
          </p>
        </section>
        <BookCatalog />
      </main>
    </div>
  )
}
