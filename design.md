# Skill Trust — Design System and Interface Plan

## Visual direction

Use a light blue-and-white interface with restrained blue-to-cyan gradients. The product should feel clear, credible and easy to verify. White cards and readable tables carry the dashboards; gradients emphasize the brand and landing-page illustration rather than dense data.

MVP ships a complete light theme. Dark mode is deferred until all status, chart and form tokens have accessible dark equivalents.

## Color tokens

| Token | Value | Usage |
| --- | --- | --- |
| `--background` | `#F8FAFC` | App background |
| `--surface` | `#FFFFFF` | Cards, menus, forms |
| `--surface-blue` | `#EFF6FF` | Informational panels and active navigation background |
| `--primary` | `#1D4ED8` | Primary actions, links and focus accents |
| `--primary-hover` | `#1E40AF` | Hover/pressed actions |
| `--heading` | `#0F172A` | Titles and key values |
| `--text` | `#334155` | Body copy |
| `--muted` | `#475569` | Secondary labels |
| `--border` | `#CBD5E1` | Dividers and boundaries |
| `--control-border` | `#64748B` | Inputs requiring a distinct control outline |
| `--success` | `#166534` | Valid/issued text with `#F0FDF4` background |
| `--warning` | `#92400E` | Pending/expiry text with `#FFFBEB` background |
| `--danger` | `#B91C1C` | Revoked/invalid/error text with `#FEF2F2` background |
| `--neutral` | `#475569` | Draft/not-found text with `#F1F5F9` background |

Brand gradient: `linear-gradient(135deg, #1D4ED8 0%, #2563EB 55%, #0891B2 100%)`. Use for decorative hero surfaces, logo accents and small highlights. Keep body text on solid surfaces; verify contrast before putting text over gradients. Primary buttons use solid blue with white text.

## Fonts and typography

Use **Inter**, self-hosted through the application font setup where available, with `system-ui, sans-serif` fallback. Use a system monospace stack for credential IDs, wallet addresses and transaction hashes. Avoid additional font families in the MVP.

| Element | Desktop | Mobile | Weight / line height |
| --- | --- | --- | --- |
| Landing hero | 48 px | 34 px | 700 / 1.15 |
| Page heading | 32 px | 28 px | 700 / 1.25 |
| Section heading | 24 px | 22 px | 600 / 1.3 |
| Card heading | 18 px | 18 px | 600 / 1.4 |
| Body | 16 px | 16 px | 400 / 1.6 |
| Label / table | 14 px | 14 px | 500 / 1.5 |
| Helper / metadata | 12 px | 12 px | 400 / 1.5 |

Use one H1 per page and logical heading order. Dates use unambiguous formats; verification reports include timezone. Long hashes can truncate visually but need labeled copy controls and access to the full value.

## Layout and spacing

- Base spacing scale: 4, 8, 12, 16, 24, 32, 48 and 64 px.
- Public content max width: 1200 px. Dashboard content max width: 1440 px.
- Desktop sidebar: 248 px; top bar: approximately 64 px. Collapse into an accessible navigation drawer on mobile.
- Page padding: 24–32 px desktop, 16 px mobile. Card padding: 20–24 px desktop, 16 px mobile.
- Cards: 12 px radius, subtle border and minimal shadow. Inputs/buttons: 8 px radius and at least 44 px interaction height.
- Desktop lists use tables; small screens use labeled cards or explicitly scrollable table regions without losing actions.
- Statistics use one column on small screens and up to four columns on desktop. Show real counts only.

## Key screens

| Screen | Content and primary action |
| --- | --- |
| Landing | Explain issuance and verification; primary “Verify a credential”; secondary institution registration |
| Login/register | Focused form, password visibility control, inline errors, verification/resend guidance |
| Student dashboard | Credential summary, recent credentials, status filters, wallet/settings access |
| Credential details | Title, issuer, status, dates, skills, chain references; share and authorized PDF download |
| Institution application | Required institution fields, review state, actionable rejection feedback |
| Institution dashboard | Approval/sync state, issuance summary, templates and issuer activity |
| Issue credential | Template → recipient/details → preview → wallet approval → confirmation progress |
| Public verification | ID/search entry, prominent result, check breakdown, network and checked-at time |
| Employer workspace | Credential input, consented details, verification history and reports |
| Admin review | Application queue, supporting evidence, approval/rejection with audit context |

Dashboard cards must support no-data, loading, populated, denied and failed states. Empty credentials show “Your credentials will appear here when an institution issues them.” Approved status must never be implied by decorative badges while chain registration is pending.

## Credential and transaction states

| State | Presentation |
| --- | --- |
| VALID / ISSUED | Green icon plus explicit label and confirmation/check timestamp |
| PENDING | Amber label, transaction progress and link when available |
| REVOKED | Red label, revocation time; no green success summary |
| EXPIRED | Amber label and expiry date |
| INVALID | Red label and safe explanation of failed integrity/evidence check |
| NOT_FOUND | Neutral result, correct-ID guidance and retry action |
| Service unavailable | Error panel explaining the check could not complete; no validity claim |

Wallet progress distinguishes awaiting signature, submitted, mined, confirming and confirmed. Offer useful recovery for rejected signature, wrong network, insufficient testnet funds, reverted transaction and delayed confirmation. Wallet addresses and explorer links must identify the network.

## Interactions, privacy and accessibility

- Forms retain safe entered values after validation errors and move focus to an error summary when appropriate.
- Destructive revocation requires a review dialog naming the credential, explaining permanence and requesting a reason. Submit once and show pending state.
- Sharing defaults to minimal disclosure. Show exactly which fields a private link exposes, its expiry and a revoke action. Explain that downloaded/shared copies cannot be recalled.
- Never rely only on color: use labels and icons. Provide visible keyboard focus, accessible dialog focus handling and screen-reader announcements for asynchronous status.
- Target WCAG AA: verify normal text at 4.5:1, large text at 3:1 and relevant controls/focus indicators at 3:1. Validate actual combinations rather than assuming token colors guarantee compliance.
- Respect reduced motion; keep ordinary transitions around 150–200 ms. Avoid looping decorative animation in dashboards.
- QR codes need clear quiet space, dark modules on white, a readable adjacent URL and scan checks on rendered PDFs and mobile screens.
- Certificate PDFs use a white print-friendly layout with title, issuer, recipient, dates, ID, verification URL and QR. Avoid ink-heavy gradient backgrounds.

## Design delivery checks

Inspect auth, dashboards, issuance and verification at 360 px, 768 px and desktop widths. Check long institution names, many credentials, missing optional fields, keyboard-only operation, invalid forms, wallet disconnection, unavailable RPC and revoked/expired results. Capture representative screens during implementation; this document defines the design and does not claim those screens already exist.
