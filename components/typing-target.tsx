import { cn } from "@/lib/utils"

export function TypingTarget({
  target,
  typed,
}: {
  target: string
  typed: string
}) {
  const occupied = Array.from(typed)
  return (
    <p className="whitespace-pre-wrap" aria-label="Typing target">
      {Array.from(target, (character, position) => {
        const wrong =
          position < occupied.length && occupied[position] !== character
        return (
          <span
            key={position}
            className={cn(
              position === occupied.length && "bg-foreground text-background",
              wrong &&
                "bg-destructive/15 text-destructive underline decoration-wavy"
            )}
          >
            {character}
          </span>
        )
      })}
    </p>
  )
}
