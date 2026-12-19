# Ultralight

A proposed preset for small changes. Here’s the whole `brief.md`.

> **Export filtered orders for finance**
>
> - Export all matching orders across pages. Keep the table paginated.
> - For repeated order IDs, keep the first matching row.
> - Disable Export only when nothing matches.
> - Keep the CSV header `Order ID,Total` so finance can still import it.

The title names the goal. Each bullet is an acceptance check. One is enough if it covers the change.

- **Explore** helps you decide what matters. “Just this page or all matches?”
- **Propose** saves the brief and shows it for review. Revise a bullet in place.
- **Apply** works from that page, even in a fresh session. The agent reports results and untested cases in chat.
- **Archive** keeps the page as history. It leaves the main specs alone.

If a main spec says “current page only,” show that conflict before coding and agree on the correction. If a key decision won’t fit, split the change or use the full workflow.
