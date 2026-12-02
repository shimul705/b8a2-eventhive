// src/app.ts
import cors from "cors";
import express from "express";

// src/config/db.ts
import { Pool } from "pg";

// src/config/env.ts
import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.join(process.cwd(), ".env"), quiet: true });
var required = ["DATABASE_URL", "JWT_SECRET"];
for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}
var env = {
  port: Number(process.env.PORT) || 5e3,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d"
};
var env_default = env;

// src/config/db.ts
var pool = new Pool({
  connectionString: env_default.databaseUrl,
  max: 10,
  idleTimeoutMillis: 3e4,
  connectionTimeoutMillis: 1e4
});
pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error:", err.message);
});

// src/db/schema.ts
var schemaSQL = `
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

// src/db/index.ts
var ready = null;
var initDB = () => {
  if (!ready) {
    ready = pool.query(schemaSQL).then(() => void 0).catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
};

// src/middleware/error.middleware.ts
import { ZodError } from "zod";

// src/utils/AppError.ts
var AppError = class extends Error {
  statusCode;
  errors;
  constructor(statusCode, message, errors) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.errors = errors;
    Error.captureStackTrace?.(this, this.constructor);
  }
};

// src/middleware/error.middleware.ts
var send = (res, status, message, errors) => {
  const body = { success: false, message };
  if (errors && errors.length > 0) body.errors = errors;
  res.status(status).json(body);
};
var errorHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    return send(res, err.statusCode, err.message, err.errors);
  }
  if (err instanceof ZodError) {
    return send(
      res,
      400,
      "Validation Error",
      err.issues.map((i) => ({
        field: i.path.join(".") || "body",
        message: i.message
      }))
    );
  }
  const e = err;
  if (e.type === "entity.parse.failed") {
    return send(res, 400, "Invalid JSON in request body");
  }
  if (typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    return send(res, e.status, "Invalid request");
  }
  switch (e.code) {
    case "23505":
      return send(res, 409, "Resource already exists");
    case "23514":
    // check_violation
    case "22P02":
    // invalid_text_representation
    case "22003":
    // numeric_value_out_of_range
    case "22001":
    // string_data_right_truncation
    case "22007":
    // invalid_datetime_format
    case "22008":
      return send(res, 400, "Invalid input value");
    case "23503":
      return send(res, 409, "Operation conflicts with related data");
    default:
      break;
  }
  console.error("Unhandled error:", err);
  return send(res, 500, "Internal Server Error");
};
var notFoundHandler = (req, res) => {
  send(res, 404, `Route not found: ${req.method} ${req.originalUrl}`);
};

// src/modules/auth/auth.route.ts
import { Router } from "express";

// src/middleware/validate.middleware.ts
var validateBody = (schema) => (req, _res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) {
    const errors = result.error.issues.map((issue) => ({
      field: issue.path.join(".") || "body",
      message: issue.message
    }));
    throw new AppError(400, "Validation Error", errors);
  }
  req.body = result.data;
  next();
};

// src/utils/sendResponse.ts
var sendResponse = (res, payload) => {
  res.status(payload.statusCode).json({
    success: true,
    message: payload.message,
    data: payload.data
  });
};
var sendResponse_default = sendResponse;

// src/modules/auth/auth.service.ts
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
var SALT_ROUNDS = 10;
var DUMMY_HASH = bcrypt.hashSync("dummy-password", SALT_ROUNDS);
var signup = async (payload) => {
  const { name, email: email2, password, role } = payload;
  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password, role)
       VALUES ($1, $2, $3, COALESCE($4, 'attendee'))
       RETURNING id, name, email, role, created_at, updated_at`,
      [name, email2, hashedPassword, role ?? null]
    );
    return result.rows[0];
  } catch (error) {
    if (error.code === "23505") {
      throw new AppError(409, "Email already registered");
    }
    throw error;
  }
};
var login = async (payload) => {
  const { email: email2, password } = payload;
  const result = await pool.query(
    `SELECT id, name, email, role, password FROM users WHERE email = $1`,
    [email2]
  );
  const user = result.rows[0];
  const passwordMatches = await bcrypt.compare(
    password,
    user ? user.password : DUMMY_HASH
  );
  if (!user || !passwordMatches) {
    throw new AppError(401, "Invalid email or password");
  }
  const token = jwt.sign({ id: user.id, role: user.role }, env_default.jwtSecret, {
    expiresIn: env_default.jwtExpiresIn,
    algorithm: "HS256"
  });
  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    }
  };
};
var authService = { signup, login };

// src/modules/auth/auth.controller.ts
var signup2 = async (req, res) => {
  const data = await authService.signup(req.body);
  sendResponse_default(res, {
    statusCode: 201,
    message: "User registered successfully",
    data
  });
};
var login2 = async (req, res) => {
  const data = await authService.login(req.body);
  sendResponse_default(res, {
    statusCode: 200,
    message: "Login successful",
    data
  });
};
var authController = { signup: signup2, login: login2 };

// src/modules/auth/auth.validation.ts
import { z } from "zod";
var email = z.string("Email is required").trim().toLowerCase().max(255, "Email must be at most 255 characters").pipe(z.email("Invalid email address"));
var signupSchema = z.object({
  name: z.string("Name is required").trim().min(1, "Name is required").max(255, "Name must be at most 255 characters"),
  email,
  password: z.string("Password is required").min(6, "Password must be at least 6 characters").max(72, "Password must be at most 72 characters"),
  role: z.enum(["attendee", "organizer"], "Role must be either attendee or organizer").optional()
});
var loginSchema = z.object({
  email,
  password: z.string("Password is required").min(1, "Password is required")
});

// src/modules/auth/auth.route.ts
var router = Router();
router.post("/signup", validateBody(signupSchema), authController.signup);
router.post("/login", validateBody(loginSchema), authController.login);
var authRoute = router;

// src/modules/booking/booking.route.ts
import { Router as Router2 } from "express";

// src/middleware/auth.middleware.ts
import jwt2 from "jsonwebtoken";

// src/types/index.ts
var USER_ROLE = {
  attendee: "attendee",
  organizer: "organizer"
};

// src/middleware/auth.middleware.ts
var isRole = (value) => value === USER_ROLE.attendee || value === USER_ROLE.organizer;
var extractToken = (header) => {
  if (!header) return null;
  const value = header.trim();
  const token = /^bearer\s+/i.test(value) ? value.replace(/^bearer\s+/i, "").trim() : value;
  return token.length > 0 && !/\s/.test(token) ? token : null;
};
var authenticate = (req, _res, next) => {
  const token = extractToken(req.headers.authorization);
  if (!token) {
    throw new AppError(401, "Unauthorized: missing or malformed token");
  }
  let decoded;
  try {
    decoded = jwt2.verify(token, env_default.jwtSecret, { algorithms: ["HS256"] });
  } catch {
    throw new AppError(401, "Unauthorized: invalid or expired token");
  }
  if (typeof decoded === "string" || typeof decoded.id !== "number" || !isRole(decoded.role)) {
    throw new AppError(401, "Unauthorized: invalid token payload");
  }
  req.user = { id: decoded.id, role: decoded.role };
  next();
};
var authorize = (...roles) => (req, _res, next) => {
  if (!req.user) {
    throw new AppError(401, "Unauthorized: authentication required");
  }
  if (!roles.includes(req.user.role)) {
    throw new AppError(
      403,
      "Forbidden: you do not have permission to perform this action"
    );
  }
  next();
};

// src/utils/parseId.ts
var MAX_INT4 = 2147483647;
var parseId = (value, field = "id") => {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new AppError(400, "Validation Error", [
      { field, message: "Must be a positive integer" }
    ]);
  }
  const id = Number(value);
  if (id > MAX_INT4) {
    throw new AppError(400, "Validation Error", [
      { field, message: "Must be a positive integer" }
    ]);
  }
  return id;
};

// src/utils/transaction.ts
var withTransaction = async (work) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
    }
    throw error;
  } finally {
    client.release();
  }
};

// src/modules/booking/booking.service.ts
var BOOKING_COLUMNS = `id, event_id, attendee_id, tickets_booked,
  total_price, status, created_at, updated_at`;
var createBooking = async (user, payload) => withTransaction(async (client) => {
  const { event_id, tickets_booked } = payload;
  const found = await client.query(
    `SELECT id, organizer_id, date, available_seats, price,
              (date <= NOW()) AS has_passed
         FROM events
        WHERE id = $1
          FOR UPDATE`,
    [event_id]
  );
  const event = found.rows[0];
  if (!event) throw new AppError(404, "Event not found");
  if (event.organizer_id === user.id) {
    throw new AppError(403, "Organizers cannot book tickets for their own events");
  }
  if (event.has_passed) {
    throw new AppError(400, "Cannot book tickets for an event that has already passed");
  }
  if (event.available_seats < tickets_booked) {
    throw new AppError(400, "Insufficient available seats for this event");
  }
  await client.query(
    `UPDATE events
          SET available_seats = available_seats - $1::int,
              updated_at = NOW()
        WHERE id = $2`,
    [tickets_booked, event_id]
  );
  const inserted = await client.query(
    `INSERT INTO bookings (event_id, attendee_id, tickets_booked, total_price, status)
       VALUES ($1::int, $2::int, $3::int, $4::numeric * $3::int, 'confirmed')
       RETURNING ${BOOKING_COLUMNS}`,
    [event_id, user.id, tickets_booked, event.price]
  );
  return inserted.rows[0];
});
var getUserBookings = async (userId) => {
  const result = await pool.query(
    `SELECT b.id, b.tickets_booked, b.total_price, b.status, b.created_at,
            e.id AS event_id, e.title AS event_title,
            e.date AS event_date, e.location AS event_location
       FROM bookings b
       JOIN events e ON e.id = b.event_id
      WHERE b.attendee_id = $1
      ORDER BY b.created_at DESC, b.id DESC`,
    [userId]
  );
  return result.rows.map((row) => ({
    id: row.id,
    event: {
      id: row.event_id,
      title: row.event_title,
      date: row.event_date,
      location: row.event_location
    },
    tickets_booked: row.tickets_booked,
    total_price: row.total_price,
    status: row.status,
    created_at: row.created_at
  }));
};
var cancelBooking = async (bookingId, user) => withTransaction(async (client) => {
  const lookup = await client.query(
    `SELECT id, event_id, attendee_id FROM bookings WHERE id = $1`,
    [bookingId]
  );
  const found = lookup.rows[0];
  if (!found) throw new AppError(404, "Booking not found");
  if (found.attendee_id !== user.id) {
    throw new AppError(403, "Forbidden: you can only cancel your own bookings");
  }
  const eventResult = await client.query(
    `SELECT id, (date <= NOW()) AS has_passed FROM events WHERE id = $1 FOR UPDATE`,
    [found.event_id]
  );
  const bookingResult = await client.query(
    `SELECT id, tickets_booked, status FROM bookings WHERE id = $1 FOR UPDATE`,
    [bookingId]
  );
  const event = eventResult.rows[0];
  const booking = bookingResult.rows[0];
  if (!event || !booking) throw new AppError(404, "Booking not found");
  if (booking.status === "cancelled") {
    throw new AppError(409, "Booking is already cancelled");
  }
  if (event.has_passed) {
    throw new AppError(
      400,
      "Cannot cancel a booking after the event has started"
    );
  }
  const updated = await client.query(
    `UPDATE bookings
          SET status = 'cancelled', updated_at = NOW()
        WHERE id = $1
        RETURNING ${BOOKING_COLUMNS}`,
    [bookingId]
  );
  await client.query(
    `UPDATE events
          SET available_seats = available_seats + $1::int,
              updated_at = NOW()
        WHERE id = $2`,
    [booking.tickets_booked, event.id]
  );
  return updated.rows[0];
});
var bookingService = {
  createBooking,
  getUserBookings,
  cancelBooking
};

// src/modules/booking/booking.controller.ts
var currentUser = (req) => {
  if (!req.user) throw new AppError(401, "Unauthorized");
  return req.user;
};
var createBooking2 = async (req, res) => {
  const data = await bookingService.createBooking(currentUser(req), req.body);
  sendResponse_default(res, {
    statusCode: 201,
    message: "Tickets booked successfully",
    data
  });
};
var getUserBookings2 = async (req, res) => {
  const data = await bookingService.getUserBookings(currentUser(req).id);
  sendResponse_default(res, {
    statusCode: 200,
    message: "Bookings retrieved successfully",
    data
  });
};
var cancelBooking2 = async (req, res) => {
  const data = await bookingService.cancelBooking(
    parseId(req.params.id),
    currentUser(req)
  );
  sendResponse_default(res, {
    statusCode: 200,
    message: "Booking cancelled successfully",
    data
  });
};
var bookingController = {
  createBooking: createBooking2,
  getUserBookings: getUserBookings2,
  cancelBooking: cancelBooking2
};

// src/modules/booking/booking.validation.ts
import { z as z2 } from "zod";
var MAX_INT42 = 2147483647;
var createBookingSchema = z2.object({
  event_id: z2.number("Event id must be a number").int("Event id must be an integer").min(1, "Event id must be a positive integer").max(MAX_INT42, "Event id is too large"),
  tickets_booked: z2.number("Tickets booked must be a number").int("Tickets booked must be an integer").min(1, "Must be at least 1").max(MAX_INT42, "Tickets booked is too large")
});

// src/modules/booking/booking.route.ts
var router2 = Router2();
var anyRole = authorize(USER_ROLE.attendee, USER_ROLE.organizer);
router2.post(
  "/",
  authenticate,
  anyRole,
  validateBody(createBookingSchema),
  bookingController.createBooking
);
router2.get("/", authenticate, anyRole, bookingController.getUserBookings);
router2.patch(
  "/:id/cancel",
  authenticate,
  anyRole,
  bookingController.cancelBooking
);
var bookingRoute = router2;

// src/modules/event/event.route.ts
import { Router as Router3 } from "express";

// src/modules/event/event.service.ts
var EVENT_COLUMNS = `id, title, description, category, date, location,
  total_seats, available_seats, price, organizer_id, created_at, updated_at`;
var UPDATABLE_FIELDS = [
  "title",
  "description",
  "category",
  "date",
  "location",
  "total_seats",
  "price"
];
var escapeLike = (value) => value.replace(/[\\%_]/g, "\\$&");
var createEvent = async (organizerId, payload) => {
  const { title, description, category, date: date2, location, total_seats, price: price2 } = payload;
  const result = await pool.query(
    `INSERT INTO events
       (title, description, category, date, location,
        total_seats, available_seats, price, organizer_id)
     VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8)
     RETURNING ${EVENT_COLUMNS}`,
    [title, description, category, date2, location, total_seats, price2, organizerId]
  );
  return result.rows[0];
};
var getAllEvents = async (search) => {
  const pattern = search ? `%${escapeLike(search)}%` : null;
  const result = await pool.query(
    `SELECT ${EVENT_COLUMNS}
       FROM events
      WHERE ($1::text IS NULL OR title ILIKE $1::text OR description ILIKE $1::text)
      ORDER BY created_at DESC, id DESC`,
    [pattern]
  );
  return result.rows;
};
var getEventById = async (id) => {
  const result = await pool.query(
    `SELECT e.id, e.title, e.description, e.category, e.date, e.location,
            e.total_seats, e.available_seats, e.price, e.organizer_id,
            e.created_at, e.updated_at,
            u.id AS org_id, u.name AS org_name, u.email AS org_email
       FROM events e
       JOIN users u ON u.id = e.organizer_id
      WHERE e.id = $1`,
    [id]
  );
  const row = result.rows[0];
  if (!row) throw new AppError(404, "Event not found");
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    date: row.date,
    location: row.location,
    total_seats: row.total_seats,
    available_seats: row.available_seats,
    price: row.price,
    organizer_id: row.organizer_id,
    organizer: {
      id: row.org_id,
      name: row.org_name,
      email: row.org_email
    },
    created_at: row.created_at,
    updated_at: row.updated_at
  };
};
var updateEvent = async (id, user, payload) => withTransaction(async (client) => {
  const found = await client.query(
    `SELECT id, organizer_id, available_seats FROM events WHERE id = $1 FOR UPDATE`,
    [id]
  );
  const event = found.rows[0];
  if (!event) throw new AppError(404, "Event not found");
  if (event.organizer_id !== user.id) {
    throw new AppError(403, "Forbidden: you can only update your own events");
  }
  const setClauses = [];
  const values = [];
  for (const field of UPDATABLE_FIELDS) {
    const value = payload[field];
    if (value !== void 0) {
      values.push(value);
      setClauses.push(`${field} = $${values.length}`);
    }
  }
  if (payload.total_seats !== void 0) {
    const sold = await client.query(
      `SELECT COALESCE(SUM(tickets_booked), 0)::int AS sold
           FROM bookings
          WHERE event_id = $1 AND status = 'confirmed'`,
      [id]
    );
    const available = payload.total_seats - sold.rows[0].sold;
    if (available < 0) {
      throw new AppError(
        400,
        "Total seats cannot be lower than the number of tickets already sold"
      );
    }
    values.push(available);
    setClauses.push(`available_seats = $${values.length}`);
  }
  setClauses.push("updated_at = NOW()");
  values.push(id);
  const result = await client.query(
    `UPDATE events
          SET ${setClauses.join(", ")}
        WHERE id = $${values.length}
        RETURNING ${EVENT_COLUMNS}`,
    values
  );
  return result.rows[0];
});
var deleteEvent = async (id, user) => withTransaction(async (client) => {
  const found = await client.query(
    `SELECT id, organizer_id FROM events WHERE id = $1 FOR UPDATE`,
    [id]
  );
  const event = found.rows[0];
  if (!event) throw new AppError(404, "Event not found");
  if (event.organizer_id !== user.id) {
    throw new AppError(403, "Forbidden: you can only delete your own events");
  }
  const confirmed = await client.query(
    `SELECT 1 FROM bookings WHERE event_id = $1 AND status = 'confirmed' LIMIT 1`,
    [id]
  );
  if (confirmed.rowCount && confirmed.rowCount > 0) {
    throw new AppError(
      400,
      "Cannot delete an event that has confirmed bookings"
    );
  }
  await client.query(`DELETE FROM events WHERE id = $1`, [id]);
});
var eventService = {
  createEvent,
  getAllEvents,
  getEventById,
  updateEvent,
  deleteEvent
};

// src/modules/event/event.controller.ts
var currentUser2 = (req) => {
  if (!req.user) throw new AppError(401, "Unauthorized");
  return req.user;
};
var createEvent2 = async (req, res) => {
  const data = await eventService.createEvent(currentUser2(req).id, req.body);
  sendResponse_default(res, {
    statusCode: 201,
    message: "Event created successfully",
    data
  });
};
var getAllEvents2 = async (req, res) => {
  const { search } = req.query;
  if (search !== void 0 && typeof search !== "string") {
    throw new AppError(400, "Validation Error", [
      { field: "search", message: "Must be a string" }
    ]);
  }
  const term = search?.trim();
  const data = await eventService.getAllEvents(term ? term : void 0);
  sendResponse_default(res, {
    statusCode: 200,
    message: "Events retrieved successfully",
    data
  });
};
var getEventById2 = async (req, res) => {
  const data = await eventService.getEventById(parseId(req.params.id));
  sendResponse_default(res, {
    statusCode: 200,
    message: "Event retrieved successfully",
    data
  });
};
var updateEvent2 = async (req, res) => {
  const data = await eventService.updateEvent(
    parseId(req.params.id),
    currentUser2(req),
    req.body
  );
  sendResponse_default(res, {
    statusCode: 200,
    message: "Event updated successfully",
    data
  });
};
var deleteEvent2 = async (req, res) => {
  await eventService.deleteEvent(parseId(req.params.id), currentUser2(req));
  sendResponse_default(res, {
    statusCode: 200,
    message: "Event deleted successfully",
    data: null
  });
};
var eventController = {
  createEvent: createEvent2,
  getAllEvents: getAllEvents2,
  getEventById: getEventById2,
  updateEvent: updateEvent2,
  deleteEvent: deleteEvent2
};

// src/modules/event/event.validation.ts
import { z as z3 } from "zod";
var MAX_INT43 = 2147483647;
var text = (label, max) => z3.string(`${label} is required`).trim().min(1, `${label} is required`).max(max, `${label} must be at most ${max} characters`);
var ISO_LIKE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
var date = z3.string("Date is required").trim().refine((v) => ISO_LIKE.test(v) && !Number.isNaN(Date.parse(v)), {
  message: "Date must be a valid ISO 8601 date"
}).transform((v) => new Date(v).toISOString());
var totalSeats = z3.number("Total seats must be a number").int("Total seats must be an integer").min(1, "Total seats must be greater than 0").max(MAX_INT43, "Total seats is too large");
var price = z3.number("Price must be a number").min(0, "Price must be 0 or greater").max(9999999999e-2, "Price is too large").refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, {
  message: "Price must have at most 2 decimal places"
});
var createEventSchema = z3.object({
  title: text("Title", 255),
  description: text("Description", 1e4),
  category: text("Category", 100),
  date,
  location: text("Location", 255),
  total_seats: totalSeats,
  price
});
var updateEventSchema = z3.object({
  title: text("Title", 255),
  description: text("Description", 1e4),
  category: text("Category", 100),
  date,
  location: text("Location", 255),
  total_seats: totalSeats,
  price
}).partial().refine((body) => Object.values(body).some((v) => v !== void 0), {
  message: "At least one updatable field is required"
});

// src/modules/event/event.route.ts
var router3 = Router3();
router3.post(
  "/",
  authenticate,
  authorize(USER_ROLE.organizer),
  validateBody(createEventSchema),
  eventController.createEvent
);
router3.get("/", eventController.getAllEvents);
router3.get("/:id", eventController.getEventById);
router3.patch(
  "/:id",
  authenticate,
  authorize(USER_ROLE.organizer),
  validateBody(updateEventSchema),
  eventController.updateEvent
);
router3.delete(
  "/:id",
  authenticate,
  authorize(USER_ROLE.organizer),
  eventController.deleteEvent
);
var eventRoute = router3;

// src/app.ts
var app = express();
app.use(cors());
app.use(express.json());
app.use(async (_req, _res, next) => {
  try {
    await initDB();
    next();
  } catch (error) {
    next(error);
  }
});
app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "EventHive API is running",
    data: null
  });
});
app.use("/api/v1/auth", authRoute);
app.use("/api/v1/events", eventRoute);
app.use("/api/v1/bookings", bookingRoute);
app.use(notFoundHandler);
app.use(errorHandler);
var app_default = app;

// src/server.ts
if (!process.env.VERCEL) {
  initDB().then(() => {
    app_default.listen(env_default.port, () => {
      console.log(`EventHive API running on port ${env_default.port}`);
    });
  }).catch((error) => {
    console.error("Failed to initialise the database:", error);
    process.exit(1);
  });
}
var server_default = app_default;
export {
  server_default as default
};
//# sourceMappingURL=server.js.map