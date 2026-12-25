# Sid Railworks

Private DRU–CMGR railway project operations app. Built with React/Vinext, Cloudflare D1 and R2 via Sites.

## Operations

- Progress by date, side, segment, stage and daily/cumulative basis.
- Material opening balances, receipts, transfers, consumption, supplier returns and physical counts.
- Labour crews, attendance, rates, overtime and task allocation.
- Equipment hour meters, idle time, diesel and agreed charges.
- Supplier invoices, matched payments, receipts, advances and railway billing milestones.
- Next-day plans with named owner, quantities, labour, equipment, materials and readiness.
- Office review queue, append-preserving correction through void/replacement, audit trail.
- Authenticated photo/PDF attachments (8 MB), CSV export, printable dated reports.

## Access

The app requires authenticated ChatGPT identity and explicit membership on every page and API. Owner identity is bound to the verified Site owner's email in a server-only module, never bootstrapped from the first visitor. Owner controls staff emails and roles. App roles do not change platform Site sharing; if Site sharing also restricts visitors, grant those visitors access there separately.

Owner: complete dashboard, receipts, contract figures, billing, approvals, audit and member management. Office: field entries plus supplier invoices and outgoing payments; own permitted submissions only. Supervisor: field entries and own submissions only. Staff cannot approve, void, view income, view billing or see contract figures. Viewer currently has no entry/register access. All writes are checked server-side. Attachments inherit linked-record visibility; unlinked uploads are restricted to their uploader and owner. Owner financial constants exist only in a server module and are returned only to the owner. Staff payloads exclude project finances, other people's records, membership lists and audit history. Staff CSV/export functionality is not provided.

## Accounting boundaries

Only approved entries affect calculations. Physical counts record discrepancy at count time and do not reset stock. Opening balances are additive and must be entered once per material/unit/location; review duplicate baselines carefully. Movement entries do not imply payment. Cost rows and cash movements are kept separate. Supplier balances match party and exact invoice reference; advances are recorded gross, without automatic allocation. Billing milestones are a register, not inferred certified earnings. Relative-date chat reports are included as unverified reference only and are not seeded to the ledger. Any concrete volume assumes a uniform taper; approved mix and PCC remain unconfirmed.

Daily progress uses explicit daily entries when available, otherwise differences of consecutive-day cumulative records for the same side/segment/stage/unit. Gaps or negative changes need review and do not produce invented daily output.

## Not connected

The optional WhatsApp Cloud API pilot (see [setup and testing](WHATSAPP-PILOT.md)) receives direct messages and bill images/PDFs from registered numbers into an owner-only inbox. No live connection is configured by default. No OCR, AI extraction, recurring notifications, payroll payout, bank access or external billing submission. The app records and reviews entries; it never executes payments. No offline submission queue. CSV export is not a full backup/restore facility.

## Development

`npm run db:generate` generates schema migrations; keep applied migrations immutable.
`npx tsc --noEmit` checks types.
`node --test lib/domain.test.mjs` runs stock, cash, invoice, validation and progress tests.
Build/deploy using the Sites workflow helper. Production storage is separate from local preview.
