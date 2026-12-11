import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

// Layout fixtures only: these entries do not assert hosted audio availability.
// Replace with the hosted catalog when book sessions are connected.
const previewBooks = [
  {
    id: "oz",
    title: "The Wonderful Wizard of Oz",
    author: "L. Frank Baum",
    description:
      "Dorothy’s journey begins on the Kansas prairie, before a cyclone carries her to Oz.",
  },
  {
    id: "alice",
    title: "Alice's Adventures in Wonderland",
    author: "Lewis Carroll",
    description:
      "A rabbit hole leads Alice into a world of curious creatures and unlikely conversations.",
  },
  {
    id: "time-machine",
    title: "The Time Machine",
    author: "H. G. Wells",
    description:
      "The Time Traveller takes his guests beyond the familiar world and into the distant future.",
  },
]

export function BookCatalog() {
  return (
    <section aria-labelledby="books-heading" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 id="books-heading" className="font-heading text-xl font-medium">
          All books
        </h2>
        <p id="catalog-preview" className="text-sm text-muted-foreground">
          Catalog preview. Book sessions aren’t connected yet.
        </p>
      </div>
      <ul
        aria-label="Books"
        className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
      >
        {previewBooks.map((book) => (
          <li key={book.id} className="min-w-0">
            <Card className="h-full">
              <CardHeader>
                <CardTitle>
                  <h3>{book.title}</h3>
                </CardTitle>
                <CardDescription>{book.author}</CardDescription>
              </CardHeader>
              <CardContent className="flex-1">
                <p>{book.description}</p>
              </CardContent>
              <CardFooter>
                <Button
                  disabled
                  className="w-full"
                  aria-label={`Start ${book.title}`}
                  aria-describedby="catalog-preview"
                >
                  Start book
                </Button>
              </CardFooter>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  )
}
