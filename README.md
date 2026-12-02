# 🎉 EventHive API
 
Event & ticket booking backend for community events: seat-count inventory, automatic price calculation and role-based event organization (`attendee` / `organizer`).
 
| | |
| :-- | :-- |
| **Live API** | https://b8a2-eventhive.vercel.app |
| **GitHub Repo** | https://github.com/shimul705/b8a2-eventhive |
| **Interview Video** | [Q1 – JWT Authentication Flow](https://youtu.be/4RUN5_n14oM) · [Q2 – Role-Based Authorization](https://youtu.be/5x8DquD3N-0) |
 
## Tech Stack
 
- **Node.js** 22 LTS · **TypeScript** (`strict: true`)
- **Express 5** — feature-based layered architecture (`route → controller → service`)
- **PostgreSQL** via native **`pg` Pool** — raw, **parameterized** SQL only (no ORM)
- **bcryptjs** (10 salt rounds) · **jsonwebtoken** (JWT, `{ id, role }` payload)
- **Zod** validation middleware · centralized error handler with a custom `AppError`
## Project Structure
 
```text
├── schema.sql                  # Full database schema (users, events, bookings)
├── .env.example
├── vercel.json · tsup.config.ts · tsconfig.json
├── scripts/
│   └── sync-schema.mjs         # schema.sql -> src/db/schema.ts
└── src/
    ├── app.ts · server.ts
    ├── config/        env.ts, db.ts (pg Pool)
    ├── db/            index.ts (initDB), schema.ts
    ├── middleware/    auth.middleware.ts (JWT + RBAC), validate.middleware.ts, error.middleware.ts
    ├── types/         role types + Express `req.user` declaration
    ├── utils/         AppError, sendResponse, parseId, transaction
    └── modules/
        ├── auth/      route · controller · service · validation
        ├── event/     route · controller · service · validation
        └── booking/   route · controller · service · validation
```
 
## Setup (local)
 
```bash
git clone https://github.com/shimul705/b8a2-eventhive.git
cd b8a2-eventhive
npm install
cp .env.example .env        # then edit the values
npm run dev                 # http://localhost:5000
```
 
Create an empty PostgreSQL database first (e.g. `createdb eventhive`). The tables are created
automatically on startup, or you can run them yourself: `psql "$DATABASE_URL" -f schema.sql`.
 
### Environment variables (`.env.example`)
 
| Variable | Description |
| :-- | :-- |
| `PORT` | Server port (default `5000`) |
| `DATABASE_URL` | PostgreSQL connection string (Neon / Supabase / Aiven) |
| `JWT_SECRET` | Secret used to sign JWTs |
| `JWT_EXPIRES_IN` | Token lifetime, e.g. `7d` |
 
### Scripts
 
| Script | Purpose |
| :-- | :-- |
| `npm run dev` | Start with `tsx watch` |
| `npm run build` | Bundle to `dist/` with `tsup` (ESM + CJS) |
| `npm start` | Run `node dist/server.js` |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run schema:sync` | Copy `schema.sql` into `src/db/schema.ts` |
 
## Deployment
 
1. **Database** — create a project on [Neon](https://neon.tech) (or Supabase / Aiven) and copy the connection string into `DATABASE_URL`.
2. **Backend** — import the GitHub repo into [Vercel](https://vercel.com). Build command `npm run build`.
   Add the environment variables `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN` (Vercel provides `PORT`).
   `vercel.json` routes every request to `dist/server.js`.
3. Tables are created automatically on the first request (or run `schema.sql` in the Neon SQL editor).
4. Live deployment: https://b8a2-eventhive.vercel.app
## Authentication
 
Protected endpoints accept the JWT in the `Authorization` header in **both** forms:
 
```text
Authorization: Bearer <JWT_TOKEN>
Authorization: <JWT_TOKEN>
```
 
Missing / malformed / expired / invalid token → `401`. Valid token but wrong role → `403`.
For `:id` endpoints, existence is checked first (`404`), then ownership (`403`).
 
## Response Format
 
```jsonc
// success
{ "success": true, "message": "Operation description", "data": {} }
// error
{ "success": false, "message": "Validation Error", "errors": [{ "field": "tickets_booked", "message": "Must be at least 1" }] }
```
 
## API Endpoints
 
Base path: `/api/v1`
 
| # | Method | Endpoint | Access |
| :-: | :-- | :-- | :-- |
| 1 | POST | `/auth/signup` | Public |
| 2 | POST | `/auth/login` | Public |
| 3 | POST | `/events` | Organizer |
| 4 | GET | `/events` (`?search=`) | Public |
| 5 | GET | `/events/:id` | Public |
| 6 | PATCH | `/events/:id` | Organizer (owner) |
| 7 | DELETE | `/events/:id` | Organizer (owner) |
| 8 | POST | `/bookings` | Attendee / Organizer |
| 9 | GET | `/bookings` | Any authenticated user |
| 10 | PATCH | `/bookings/:id/cancel` | Booking owner |
 
### 1. `POST /auth/signup`
 
```json
{ "name": "Sarah Connor", "email": "sarah@eventhive.com", "password": "securePassword123", "role": "organizer" }
```
`role` is optional (default `attendee`; only `attendee` / `organizer`).
**201** → `{ id, name, email, role, created_at, updated_at }` · **400** validation · **409** email already registered
 
### 2. `POST /auth/login`
 
```json
{ "email": "sarah@eventhive.com", "password": "securePassword123" }
```
**200** → `{ "token": "...", "user": { id, name, email, role } }` · **400** validation · **401** `Invalid email or password` (same message for unknown email / wrong password)
 
### 3. `POST /events` (organizer)
 
```json
{
  "title": "TypeScript Advanced Architecture",
  "description": "Deep dive into enterprise TS patterns and modular design.",
  "category": "tech",
  "date": "2026-12-10T10:00:00.000Z",
  "location": "Dhaka Tech Hub",
  "total_seats": 50,
  "price": 1500.00
}
```
**201** → event (`available_seats = total_seats`, `price` as `"1500.00"`, `organizer_id` taken from the token) · **400** · **401** · **403**
 
### 4. `GET /events` and `GET /events?search=TypeScript`
 
Case-insensitive partial match (`ILIKE`) on `title` or `description`; newest first. **200** → array (empty array when nothing matches).
 
### 5. `GET /events/:id`
 
**200** → event plus `organizer: { id, name, email }` · **400** invalid id · **404**
 
### 6. `PATCH /events/:id` (owner organizer)
 
Any of `title, description, category, date, location, total_seats, price` (at least one).
 
```json
{ "title": "TypeScript Masterclass", "total_seats": 60 }
```
When `total_seats` changes: `available_seats = new_total_seats - confirmed tickets sold` (`400` if negative).
Price changes only affect future bookings. **200** → updated event · **400** · **401** · **403** · **404**
 
### 7. `DELETE /events/:id` (owner organizer)
 
`400` if the event has any `confirmed` booking; otherwise deleted (its `cancelled` bookings cascade).
**200** → `{ "success": true, "message": "Event deleted successfully", "data": null }` · **401** · **403** · **404**
 
### 8. `POST /bookings`
 
```json
{ "event_id": 1, "tickets_booked": 2 }
```
Rules, in order: event exists (`404`) → organizer is not booking their own event (`403`) → event date not passed (`400`) → enough `available_seats` (`400`) → `total_price = price × tickets_booked`, seats decremented and booking inserted as `confirmed` (done atomically in one transaction with a row lock, so seats can never be oversold).
**201** → `{ id, event_id, attendee_id, tickets_booked, total_price, status, created_at, updated_at }`
 
### 9. `GET /bookings`
 
Returns only the caller's bookings, newest first, each with a nested `event: { id, title, date, location }`. An empty list returns `200` with `data: []`.
 
### 10. `PATCH /bookings/:id/cancel`
 
Rules, in order: booking exists (`404`) → belongs to caller (`403`) → not already cancelled (`409`) → event not started (`400`) → status set to `cancelled` and `tickets_booked` added back to `available_seats`.
**200** → the updated booking.
 
## Database
 
Three tables — `users`, `events`, `bookings` — see [`schema.sql`](./schema.sql). Rules are enforced in the database as well as in code via `NOT NULL`, `UNIQUE`, `CHECK` (roles, status, `total_seats > 0`, `0 <= available_seats <= total_seats`, `price >= 0`, `tickets_booked > 0`) and foreign keys (`bookings.event_id … ON DELETE CASCADE`).
 
## HTTP Status Codes
 
`200` OK · `201` Created · `400` validation / business-rule failure · `401` auth failure · `403` forbidden · `404` not found · `409` conflict · `500` unexpected error (never leaks stack traces or raw SQL errors)
 
## Interview Video
 
Two technical questions answered:
 
1. **JWT Authentication Flow** — https://youtu.be/4RUN5_n14oM
2. **Role-Based Authorization** — https://youtu.be/5x8DquD3N-0
 