# The Salesgate dual-theme look replaces the light-only brand blue

On 21 Dec 2026, one day after the brand-blue overhaul (#67, UI-0 to UI-12) merged, the project owner chose a new look: the "Salesgate" brief (`new_frontend_promt.md`), with the tab screenshot's navy and hot-pink tone and DigitalOcean's structure. It brings first-class dark and light themes, a UI-only rename to Salesgate, and a small set of showpieces bound to real ERP data. `docs/design/SALESGATE.md` is now the spec, and `DESIGN.md` keeps only its section 3 usability rules.

## Considered options

- **Rewrite every page's classes to semantic tokens.** Rejected for the first pass: about 480 `slate-*`, 92 `white` and 75 `brand-*` uses across 62 files. Instead, the existing Tailwind palette variables are redefined per theme (`:root` and `.dark`), so every page changes at once. New code uses the semantic tokens.
- **Vaul for drawers, as the brief names it.** Rejected: it pulls in Radix next to Base UI, which the brief's own one-primitive-engine rule forbids. Base UI's `Drawer.Indent` gives the same receding page.
- **The brief's CRM content (deals, MRR, pipeline).** Rejected: the product is an FMCG ERP. Each visual piece is bound to existing ERP data instead, with no new API.

## Consequences

- `bg-white` means "surface" and is navy in the dark theme, so filled coloured backgrounds that pair with `text-slate-900` must be removed where they appear.
- SR and dealer pages start in the light theme because those users are outdoors on phones. Everyone else starts dark.
