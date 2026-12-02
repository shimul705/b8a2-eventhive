// Keep in sync with /schema.sql (run `npm run schema:sync` after editing it).
export const schemaSQL = `
-- EventHive database schema (PostgreSQL)
-- Safe to run multiple times (IF NOT EXISTS). The same statements are executed
-- automatically on server start (see src/db/schema.ts).

CREATE TABLE IF NOT EXISTS users (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(255) NOT NULL CHECK (char_length(btrim(name)) > 0),
  email       VARCHAR(255) NOT NULL UNIQUE,
  password    VARCHAR(255) NOT NULL,
  role        VARCHAR(20)  NOT NULL DEFAULT 'attendee'
              CHECK (role IN ('attendee', 'organizer')),
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id               SERIAL PRIMARY KEY,
  title            VARCHAR(255)  NOT NULL CHECK (char_length(btrim(title)) > 0),
  description      TEXT          NOT NULL CHECK (char_length(btrim(description)) > 0),
  category         VARCHAR(100)  NOT NULL CHECK (char_length(btrim(category)) > 0),
  date             TIMESTAMPTZ   NOT NULL,
  location         VARCHAR(255)  NOT NULL CHECK (char_length(btrim(location)) > 0),
  total_seats      INT           NOT NULL CHECK (total_seats > 0),
  available_seats  INT           NOT NULL CHECK (available_seats >= 0),
  price            NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  organizer_id     INT           NOT NULL REFERENCES users(id),
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CONSTRAINT events_available_not_above_total CHECK (available_seats <= total_seats)
);

CREATE TABLE IF NOT EXISTS bookings (
  id              SERIAL PRIMARY KEY,
  event_id        INT           NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  attendee_id     INT           NOT NULL REFERENCES users(id),
  tickets_booked  INT           NOT NULL CHECK (tickets_booked > 0),
  total_price     NUMERIC(12,2) NOT NULL CHECK (total_price >= 0),
  status          VARCHAR(20)   NOT NULL DEFAULT 'confirmed'
                  CHECK (status IN ('confirmed', 'cancelled')),
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_organizer_id   ON events(organizer_id);
CREATE INDEX IF NOT EXISTS idx_events_created_at     ON events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_attendee_id  ON bookings(attendee_id);
CREATE INDEX IF NOT EXISTS idx_bookings_event_status ON bookings(event_id, status);
`;
