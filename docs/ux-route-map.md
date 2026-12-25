# Alliance HQ route map (UX audit)

This document inventories every user-facing route in the repo as of the mobile-first UX overhaul branch. **No routes were removed**; navigation visibility still follows `src/lib/nav/registry.ts` plus RBAC.

## Shells

| Shell | Layout file | Who sees it |
| --- | --- | --- |
| App (signed-in tools) | `src/app/[locale]/(app)/layout.tsx` → `AshedShell` | Users with app access after member link |
| Connect / marketing | `src/app/[locale]/(connect-flow)/layout.tsx` | Pre-auth, invite, Discord OAuth |
| Admin maintainer | `src/app/[locale]/(app)/admin/layout.tsx` | `hq:admin` |
| Public shared notes | `src/app/[locale]/shared/notes/[token]/page.tsx` | Token holders |

## Navigation source of truth

- **Sidebar / command palette / mobile bottom bar:** `APP_NAV_DESTINATIONS` and `ADMIN_NAV_DESTINATIONS` in `src/lib/nav/registry.ts`
- **Legacy iframe segment list:** `NAV_GROUPS` in `src/lib/nav/routes.ts` (Ashed embed paths via `trainwreckCase`)
- **Hybrid HQ + Ashed split panes:** `HYBRID_ASHED_PAGES` in `src/lib/nav/hybrid-pages.ts`

## App routes (`(app)`)

| Path | Kind | Primary tool / notes |
| --- | --- | --- |
| `/dashboard` | Native + hybrid Ashed | Alliance analytics home |
| `/activity` | Native | Global / personal activity feed |
| `/members` (+ children) | Native | Roster, commander links, onboarding reviews |
| `/commanders` | Native | Commander list (nav alias) |
| `/professions` (+ `/officer`) | Native | Season professions |
| `/plunder-plan` | Native | Plunder Plan (`plunder_plan:read`) |
| `/team-work`, `/support-teams` | Native | Notes work queue / teams |
| `/settings` (+ hub children) | Native | Alliance, Discord, trains, VS, uploads, team |
| `/account` (+ calendars, credential-shares) | Native | User account |
| `/profile` | Native | User profile |
| `/inbox` | Native | Officer reminder inbox |
| `/vs-performance` (+ buster-day, members) | Native | VS weekly planner |
| `/vs-compliance` | Native | VS compliance dashboard |
| `/my-vr`, `/my-thp`, `/my-kills`, `/my-vs-performance` | Native | Personal stats (member link) |
| `/tools/vs-calculator` | Native | Member VS calculator |
| `/trains` (+ history-import) | Native | Train conductor week |
| `/battle-plan` | Native | Battle plan board |
| `/time-off` | Native | Time off calendar |
| `/bank-management` (+ import-review) | Native | Season 5 bank strongholds |
| `/officer-intel` (+ sessions, notes, action-items) | Native | Legacy officer intel → notes migration |
| `/notes` (+ `[id]`) | Native | HQ Notes workspace |
| `/events` (+ `[eventId]`) | Native | Event evidence ledger |
| `/data-management` | Native + hybrid | Data batches |
| `/donations/store-spend` | Native | Store spend entry |
| `/viral-resistance` | Native | VR officer tooling |
| `/stat-sync` | Native | Stat sync utility |
| `/releases` | Native | Release notes |
| `/guides/*` (in-app copies) | Native | Operator guides (bank, invites, Discord train) |
| `/tools/video-upload` (+ queue, job review) | Native | Video OCR upload pipeline |
| `/tools/video-jobs` (+ analytics) | Native | Processor job ops |
| `/tools/video-processors` | Native | Slot processors |
| `/alliance/[tag]/settings` | Native | Cross-alliance settings entry |
| `/ashed/[...path]` | Embed | Direct Ashed deep links |
| `/[page]` | Iframe | Legacy Ashed pages (donations, desert-storm, …) |
| `/zombie-siege`, `/alliance-exercise`, … | Iframe | Event/report iframes per `NAV_GROUPS` |

## Admin routes (`/admin/*`)

Maintainer portal: alliances, users, UID inspector, video jobs, parse configs, experiments, inbox, member-link help, audit, commendations, game seasons, HQ events, translation reports, roster duplicates, VS inventory, system.

## Connect / auth routes (`(connect-flow)`)

`/`, `/get-started`, `/auth`, `/connect`, `/onboard`, `/invite/[token]`, `/join`, `/welcome`, `/pair`, `/b/[code]`, Discord authorize/link flows, static `/privacy` & `/terms`, hosted guides under `/guides/getting-started` and `/guides/discord-bot`.

## Design system (this branch)

| Primitive | Path | Role |
| --- | --- | --- |
| `HqPage` | `src/components/layout/HqPage.tsx` | Width + vertical rhythm inside shell main |
| `HqPageHeader` | `src/components/layout/HqPageHeader.tsx` | Title, description, actions |
| `HqCard` | `src/components/layout/HqCard.tsx` | Bordered surface panels |
| Tokens | `src/app/globals.css` | `--hq-*` colors, radii, mobile nav height |
| Mobile bottom nav | `src/components/ashed-shell/MobileBottomNav.tsx` | Dashboard, roster, trains, VS (if permitted), activity, More |
| Shell title | `src/components/ashed-shell/ShellPageTitle.tsx` | Current destination in mobile header |

Pages migrated to `HqPage` in this pass: **dashboard**, **activity**, **settings**, **profile**. Remaining screens keep existing markup; adopt `HqPage` when touched.

## Verification checklist

- [ ] Sidebar favorites / recents / Ashed toggle unchanged
- [ ] Hybrid pages still split HQ vs Ashed on desktop and tab on mobile
- [ ] Iframe `/[page]` routes still resolve via `resolveIframePage`
- [ ] RBAC-hidden destinations absent from bottom bar and sidebar