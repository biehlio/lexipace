# Use shadcn/ui first and preserve its defaults

We use the project's configured shadcn/ui components as the default UI building blocks, preserving their out-of-the-box appearance and behavior. We favor consistency, accessible interaction patterns, and straightforward upstream updates over bespoke visual treatments; owning the component source is not a reason to restyle it.

## Component selection

- Before implementing or changing UI, use the shadcn MCP to search the official `@shadcn` registry for suitable components and inspect their usage examples. Check what is already installed before adding anything.
- Prefer an existing component or a documented composition of components over custom controls or styled markup. Use the APIs supported by this project's configured component base; do not assume examples for a different base are interchangeable.
- If MCP is unavailable, report that limitation and use the official shadcn CLI and documentation for discovery. An unavailable tool is not a reason to skip component discovery.
- Add missing components through the shadcn CLI. Review generated changes and preserve existing local changes; do not overwrite components without approval.

## Styling boundaries

- Use components without additional styling whenever possible. Select built-in `variant`, `size`, and other documented props before considering custom classes.
- Keep usage-site `className` minimal and limited to necessary layout, such as placement, responsive width, and flex/grid participation. Prefer layout wrappers when practical. Preserve component colors, typography, padding, borders, radii, shadows, and interaction states.
- Use Tailwind utilities for page layout and responsive composition. Prefer flex/grid with `gap-*` for spacing, the standard spacing scale, and `size-*` when width and height are equal. Use the project's `cn()` helper for conditional or merged class names.
- Where application-owned markup needs color, use semantic theme tokens such as `bg-background`, `text-foreground`, `text-muted-foreground`, and `text-destructive`. Let theme variables handle light and dark modes rather than duplicating raw palette colors at usage sites.
- Keep shared theme values in `app/globals.css`. A theme change is a deliberate design-system decision, not a workaround for restyling one component. Avoid arbitrary values, inline styles, descendant overrides, and `!important` as shortcuts around component defaults.
- Preserve documented component composition, accessible names, keyboard interaction, and focus states. Using shadcn/ui does not replace accessibility verification.

## Exceptions and trade-offs

Custom UI is appropriate only when no suitable component or composition exists, for example the character-level typing target and its mistake feedback. Keep that domain-specific rendering separate from standard controls and use existing theme tokens and layout conventions.

Any necessary departure from component defaults must have a concrete functional or accessibility reason, documented in the change. Repeated, approved needs belong in a shared component variant rather than duplicated usage-site overrides. Purely cosmetic customization requires explicit agreement to revisit this decision.

This intentionally limits visual freedom and may require adapting a design to existing components. In return, the UI stays coherent and avoids a growing collection of one-off styles and custom interaction implementations.
