# UNICORE Frontend

Lean export of the UNICORE frontend — landing page, marketplace, and dashboard.

## Stack

- React 19 + TypeScript
- Vite 7
- ethers v6 (wallet + on-chain reads on the dashboard)
- lucide-react (icons)
- Inter / Instrument Serif / JetBrains Mono (loaded via Google Fonts in `index.html`)

## Run

```bash
npm install
npm run dev
```

Then open <http://127.0.0.1:5173/>.

## Routes

- `/` — Landing page (video hero with scroll-driven blur, editorial protocol section, collection preview, CTA + footer)
- `/dashboard` — Wallet-aware dashboard (slots, rewards, protocol panel)
- `/market` — Peer-to-peer marketplace UI (listings grid, filters, activity)

## Source layout

```
src/
  main.tsx               React mount + global CSS imports
  App.tsx                Path-based router
  Landing.tsx            Landing page component
  Market.tsx             Marketplace component
  Dashboard.tsx          Dashboard component (wallet, contract reads)
  contracts.ts           Contract addresses + ABIs (Sepolia testnet)
  styles.css             Global tokens + resets
  landing.css            Landing styles
  market.css             Marketplace styles
  dashboard-world.css    Dashboard styles
public/landing/          13 referenced image + video assets
```

## Design system (shared across all pages)

- Color palette
  - `--ink: #0a0a0c` (page background)
  - `--text: #f5f3ee` (warm cream, primary)
  - `--text-2: #c8c5bd` (secondary copy)
  - `--muted: #8a8780` (eyebrows, mono labels)
  - `--accent: #f3b72f` / `--accent-2: #ffd95a` (gold, used sparingly)
- Surfaces: dark glass with `backdrop-filter: blur(...)` + soft borders `rgba(255,255,255,0.06–0.16)`
- Typography
  - **Inter** for headlines + body
  - **Instrument Serif** italic for accent words (e.g. *UNICORE*, *real activity*)
  - **JetBrains Mono** for eyebrows, stat labels, micro-copy
- Nav: slim glass rounded-rectangle pill, fixed top, same width on every page (`var(--shell)` = `min(1240px, 100% - 48px)`)
- Buttons: 40px tall, 10px radius, cream bg + gold hover
- Section transitions on landing use a gradient + masked `backdrop-filter` so the fixed video background visibly bleeds through (and progressively blurs as you scroll).

## Notes for the design import

- The Sepolia contract addresses + ABIs in `contracts.ts` are real testnet contracts; the dashboard makes live reads when a wallet is connected. Safe to keep, or stub out `loadDashboard()` in `Dashboard.tsx` if you want pure static design work.
- The market listings and activity rows are static fixtures — easy to wire to a real API later.
- The landing's protocol section is data-driven from a `pillars` array near the top of `Landing.tsx`, so editing copy is one place.
