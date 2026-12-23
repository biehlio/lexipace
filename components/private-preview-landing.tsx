import Link from "next/link"
import { BookOpen } from "lucide-react"
import { excerpts } from "@/lib/practice/excerpt"
import { buttonVariants, Button } from "@/components/ui/button"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardFooter,
} from "@/components/ui/card"
import { PreviewThemeToggle } from "@/components/preview-theme-toggle"

export function PrivatePreviewLanding() {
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
          <BookOpen aria-hidden="true" /> Lexipace
        </div>
        <PreviewThemeToggle />
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-col gap-12 pt-12 pb-16"
      >
        <section
          className="flex max-w-2xl flex-col gap-4"
          aria-labelledby="intro-heading"
        >
          <p className="text-sm text-muted-foreground">
            Private preview · local reconstruction
          </p>
          <h1 id="intro-heading" className="text-3xl font-medium sm:text-4xl">
            Typing practice, one book at a time.
          </h1>
          <p className="text-muted-foreground">
            Read a story as you type, with narrated passages to listen back to.
          </p>
        </section>
        <section
          aria-labelledby="books-heading"
          className="flex flex-col gap-6"
        >
          <h2 id="books-heading" className="text-xl font-medium">
            All books
          </h2>
          <ul
            aria-label="Books"
            className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3"
          >
            {excerpts.map((book) => (
              <li key={book.id}>
                <Card className="h-full">
                  <CardHeader>
                    <CardTitle>
                      <h3>{book.title}</h3>
                    </CardTitle>
                    <CardDescription>{book.author}</CardDescription>
                  </CardHeader>
                  <CardFooter>
                    {book.id === "alice" ? (
                      <Link
                        prefetch={false}
                        className={buttonVariants()}
                        href="/practice?book=alice"
                        aria-label={`Start book ${book.title}`}
                      >
                        Start book
                      </Link>
                    ) : (
                      <Button disabled aria-label={`${book.title} preview`}>
                        Preview only
                      </Button>
                    )}
                  </CardFooter>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  )
}
