# Archive API

REST API for managing physical archives (multi-tenant SaaS): rooms, shelves, boxes with QR codes, folders and their pieces, requests, destruction, récolement and incidents.

Stack: **NestJS** (HTTP and modules) · **Drizzle ORM** (PostgreSQL) · **Zod** (validation) · **JWT** (auth).

## Run it

```bash
cp .env.example .env              # set DATABASE_URL and a long JWT_SECRET
npm install
npm run db:local                  # Postgres without Docker, data in .data/pg, port 45432 (keep it running)
#   or: docker compose up -d      # Postgres 16 on :5433
npm run db:migrate                # creates the 20 tables and the history trigger
npm run build && npm start        # http://localhost:3000
npm run test:e2e                  # 271 end-to-end checks against the running API
```

`npm run db:local` keeps its data in `.data/pg` (ignored by git): stop it with Ctrl+C, start it again, the data is still there.
To start over with an empty database, stop it and delete `.data/pg`.

After changing a file in `src/database/schema/`: `npm run db:generate`, then `npm run db:migrate`.

## Test with Postman

Import `postman/Archive-API.postman_collection.json`, then run the collection (Runner) or click through the folders in order.

- `0 · Setup and login` creates a new tenant every time, so you can run it again and again.
- Every request saves the ids that the next requests need (collection variables). Nothing to copy by hand.
- Three tokens are saved: `token` (admin), `archivistToken`, `viewerToken`. Some requests use the archivist or viewer token on purpose.
- Requests named `✗ …` are supposed to be refused (400, 403, 404, 409). They show the business rules at work.

Change `baseUrl` in the collection variables if the API is not on `localhost:3000`.
To regenerate the collection after adding endpoints: `python3 scripts/build-postman.py` (160 requests).

## Architecture

```
src/
├── main.ts                       start the HTTP server
├── app.module.ts                 the list of modules, in dependency order
├── config/env.ts                 environment variables, checked with Zod at startup
├── database/
│   ├── database.module.ts        Drizzle client (DB token), Db and Tx types
│   └── schema/                   one file per domain, 20 tables
│       ├── enums.ts              all Postgres enums
│       ├── core.ts               shared columns (id, tenant_id, dates) + tenants
│       ├── tenancy.ts            organisations, users, user_organisation_access
│       ├── locations.ts          level_types, nodes (physical tree)
│       ├── classification.ts     classification_nodes (plan de classement)
│       ├── document-types.ts     document_types, metadata_fields, required_pieces, retention_rules
│       ├── documents.ts          documents (folders), dossier_pieces
│       ├── requests.ts           document_requests, request_items
│       ├── history.ts            document_events (append-only)
│       ├── destruction.ts        destruction_batches, destruction_items
│       └── inventory.ts          inventory_checks, incidents
├── common/                       shared tools, no business logic
│   ├── auth/                     password hashing, @Public, @Roles, @CanWrite
│   └── http/                     Zod pipe, @Ctx() caller, database error filter
└── modules/                      one folder per business domain
    ├── auth/                     login (JWT) + global guard
    ├── history/                  writes and reads the event journal
    ├── tenancy/                  tenants, organisations, users, access rights
    ├── locations/                rooms, shelves, boxes, bureau d'ordre, QR scan, moves
    ├── classification/           plan de classement per organisation
    ├── document-types/           custom fields, expected pieces, retention
    ├── documents/                folders, folder card, completeness, legal hold
    ├── pieces/                   receive → file → withdraw
    ├── requests/                 copy, consultation, loan, transfer, restitution
    ├── destruction/              batches, double approval, procès-verbal
    ├── incidents/                lost or damaged boxes and folders
    └── inventory/                récolement (shelf and box checks)
```

### Every module has the same four files

| File | Role | Contains |
|---|---|---|
| `x.dto.ts` | What comes in | Zod schemas and their TypeScript types |
| `x.controller.ts` | HTTP | Routes, roles, validation, then one call to the service. No logic. |
| `x.service.ts` | Business rules | All the logic and all the database queries |
| `x.module.ts` | Wiring | What the module needs and what it shares |

A rule about pieces lives in `modules/pieces/pieces.service.ts` and nowhere else. A rule about who can see what lives in `TenancyService.assertOrganisationAccess`.

### Who depends on whom

```
auth, history                ◀── global, used by everyone
tenancy                      ◀── almost everyone (access rights)
locations, document-types, classification  ◀── documents  ◀── pieces, requests
incidents                    ◀── inventory
```

Dependencies only go one way: no module depends on a module that depends on it.

### Rules that hold everywhere

1. **Authentication.** Every route needs `Authorization: Bearer <token>` except `/setup` and `/auth/login`.
2. **Roles.** `admin` does everything. `archivist` works on archives. `viewer` reads and can ask for copies or consultations.
3. **Access per organisation.** Admins see every organisation. Other users only see organisations listed in `user_organisation_access` (read, write or manage). Another organisation's folder answers 404, so its existence is not revealed.
4. **Tenant isolation.** Every query filters on the caller's `tenantId`.
5. **One transaction per action.** A change and its event in `document_events` are saved together, or not at all.
6. **History is never edited.** Services only insert into `document_events`, and the database refuses `UPDATE`, `DELETE` and `TRUNCATE` on it (trigger, migration `0002_events_append_only`).
7. **Double clicks are harmless.** Every status change re-reads its row with a lock (`SELECT … FOR UPDATE`) inside its transaction: of two identical calls at the same moment, the second gets a 400.
8. **Gone is gone.** A destroyed or restituted folder only keeps its history: it cannot be moved, receive pieces, be frozen or get an incident. A lent folder cannot be moved, filed into or reported.

## Business rules covered

| Area | Rules |
|---|---|
| Boxes | A box belongs to one organisation; shelves and rooms are shared. Capacity is enforced. A node cannot move inside itself. Moving a box needs write access to its organisation; moving a shared room or shelf is admin-only. The QR code never encodes the location, so it stays valid after a move. |
| Folders | Metadata checked against the type's fields. Only in a box or a virtual box of the same organisation. Series and number are unique. Retention end date is computed from the type (none for `keep_forever`). |
| Pieces | `missing → received → filed → withdrawn`. Filing requires scanning the folder's own box. The folder becomes complete when every mandatory piece is filed. A withdrawn piece leaves a signed discharge in the folder. |
| Requests | Copy, on-site consultation (visitor, start and end time), loan with due date, transfer. Only one loan or consultation open per folder. Overdue loans can be listed. |
| Restitution | Hands over every box and folder of an organisation and marks it as gone. While it is open, and after, no new box or folder can be created for that organisation. A folder destroyed meanwhile stays `destroyed`; only what was really handed over is marked so. |
| Document types | Can be changed while in use (`PATCH`, admin): a field keeps its key and data type; a new expected piece is added as missing to the folders still here; a piece already tracked in a folder cannot be removed (make it optional); retention ends are recomputed. |
| Destruction | Only expired, unfrozen folders that are in place, never a `keep_forever` type. Execution is refused while a folder is no longer in place (lent, lost…). Folders can be excluded. Firm approval (admin), then client approval, then execution with a PV number. Folders become `destroyed` but keep their history. |
| Récolement | Shelf check by box QR, box check by folder cote. Results: found, missing, misplaced, unexpected. Missing items get an incident; items seen again are put back in service. A non-admin only checks organisations they can write to; other boxes and folders are counted (`outOfScope`), never named. |
| Incidents | Lost or damaged (water, fire, pests…). Status of the box or folder follows. One open incident at a time per box or folder. Client notification date, investigation, resolution. |

## Endpoints

| Method | Route | Who | What it does |
|---|---|---|---|
| POST | `/setup` | public | Create a customer and its admin |
| POST | `/auth/login` | public | Get a JWT |
| GET | `/auth/me` | all | Current user |
| GET/POST | `/organisations` | all / admin | Organisations (filtered by access) |
| GET/POST | `/users` | admin | Users |
| GET/POST/DELETE | `/access` | admin | Access per organisation |
| GET/POST | `/level-types` | all / admin | Room, cabinet, shelf, box… `beforeLevelId` inserts a level above another one |
| PATCH/DELETE | `/level-types/:id` | admin | Rename a level; delete one that no place uses |
| PATCH/DELETE | `/nodes/:id` | write | Change cote, label, capacity, `layout` (room plan: wall `f1`–`f4` or `centre`, order, slide −100…100; only for furniture standing in a room; `null` = automatic); delete an empty place that has no history |
| POST | `/nodes` | write | Create a place (`withQr: true` for a box) |
| GET | `/nodes/tree` | all | Physical tree |
| POST | `/nodes/:id/move` | write | Move a box or shelf |
| GET | `/nodes/:id/history` | write | History of a box |
| GET | `/scan/:qrCode` | all | Folders in the box and pieces waiting |
| GET/POST | `/classification` | all / write | Plan de classement of an organisation |
| GET/POST | `/document-types` | all / admin | Types with fields, pieces, retention |
| PATCH | `/document-types/:id` | admin | Change a type (items with an id are kept, without one added, left out removed) |
| GET/POST | `/documents` | all / write | List or create folders |
| GET | `/documents/:id` | all | Folder card: location, pieces, history |
| POST | `/documents/:id/move` | write | Move a folder to another box |
| POST | `/documents/:id/legal-hold` | admin | Freeze or unfreeze a folder |
| POST | `/documents/:id/pieces` | write | Add an extra piece |
| POST | `/documents/:id/pieces/:pieceId/receive` | write | Piece arrives at the bureau d'ordre |
| POST | `/documents/:id/pieces/:pieceId/file` | write | Piece filed (scanned box must match) |
| POST | `/documents/:id/pieces/:pieceId/withdraw` | write | Piece leaves, discharge filed |
| GET | `/pieces/pending` | all | Everything waiting at the bureau d'ordre |
| GET/POST | `/requests` | all | List or create a request |
| POST | `/requests/restitution` | admin | Restitution of a whole organisation |
| POST | `/requests/:id/approve` · `reject` · `deliver` · `return` | write | Request workflow |
| POST | `/requests/:id/cancel` | requester / write | Cancel |
| GET/POST | `/destruction-batches` | all / write | List or propose a batch |
| POST | `/destruction-batches/:id/items/:itemId/exclude` | write | Take a folder out of the batch |
| POST | `/destruction-batches/:id/approve` · `client-approval` · `execute` · `cancel` | admin | Destruction workflow |
| POST | `/inventory/shelf-check` · `/inventory/box-check` | write | Récolement |
| GET | `/inventory/report?campaign=` | write | Récolement report |
| GET/POST | `/incidents` | write | List or report an incident |
| POST | `/incidents/:id/investigate` · `notify-client` · `resolve` | write | Incident workflow |

`write` = admin or archivist, plus the right level of access to the organisation concerned.

## Before production

- Use a long random `JWT_SECRET` and HTTPS.
- Add rate limiting on `/auth/login` and protect or remove `/setup` once your tenants exist.
- Run the API with a database user that does not own the tables, so it cannot drop the history trigger.
