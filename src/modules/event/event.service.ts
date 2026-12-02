import { pool } from "../../config/db";
import { AppError } from "../../utils/AppError";
import { withTransaction } from "../../utils/transaction";
import type { AuthUser } from "../../types";
import type { CreateEventInput, UpdateEventInput } from "./event.validation";

const EVENT_COLUMNS = `id, title, description, category, date, location,
  total_seats, available_seats, price, organizer_id, created_at, updated_at`;

// Columns a client may change through PATCH (whitelist => safe to put in SQL text;
// the values themselves are always passed as $n parameters).
const UPDATABLE_FIELDS = [
  "title",
  "description",
  "category",
  "date",
  "location",
  "total_seats",
  "price",
] as const;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

const createEvent = async (organizerId: number, payload: CreateEventInput) => {
  const { title, description, category, date, location, total_seats, price } =
    payload;

  const result = await pool.query(
    `INSERT INTO events
       (title, description, category, date, location,
        total_seats, available_seats, price, organizer_id)
     VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8)
     RETURNING ${EVENT_COLUMNS}`,
    [title, description, category, date, location, total_seats, price, organizerId],
  );
  return result.rows[0];
};

const getAllEvents = async (search?: string) => {
  const pattern = search ? `%${escapeLike(search)}%` : null;

  const result = await pool.query(
    `SELECT ${EVENT_COLUMNS}
       FROM events
      WHERE ($1::text IS NULL OR title ILIKE $1::text OR description ILIKE $1::text)
      ORDER BY created_at DESC, id DESC`,
    [pattern],
  );
  return result.rows;
};

const getEventById = async (id: number) => {
  const result = await pool.query(
    `SELECT e.id, e.title, e.description, e.category, e.date, e.location,
            e.total_seats, e.available_seats, e.price, e.organizer_id,
            e.created_at, e.updated_at,
            u.id AS org_id, u.name AS org_name, u.email AS org_email
       FROM events e
       JOIN users u ON u.id = e.organizer_id
      WHERE e.id = $1`,
    [id],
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
      email: row.org_email,
    },
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
};

const updateEvent = async (
  id: number,
  user: AuthUser,
  payload: UpdateEventInput,
) =>
  withTransaction(async (client) => {
    // Lock the event row so concurrent bookings cannot change seats meanwhile.
    const found = await client.query(
      `SELECT id, organizer_id, available_seats FROM events WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const event = found.rows[0];
    if (!event) throw new AppError(404, "Event not found");
    if (event.organizer_id !== user.id) {
      throw new AppError(403, "Forbidden: you can only update your own events");
    }

    const setClauses: string[] = [];
    const values: unknown[] = [];

    for (const field of UPDATABLE_FIELDS) {
      const value = payload[field];
      if (value !== undefined) {
        values.push(value);
        setClauses.push(`${field} = $${values.length}`);
      }
    }

    // Seat adjustment: available_seats = new_total_seats - tickets already sold
    if (payload.total_seats !== undefined) {
      const sold = await client.query(
        `SELECT COALESCE(SUM(tickets_booked), 0)::int AS sold
           FROM bookings
          WHERE event_id = $1 AND status = 'confirmed'`,
        [id],
      );
      const available = payload.total_seats - sold.rows[0].sold;
      if (available < 0) {
        throw new AppError(
          400,
          "Total seats cannot be lower than the number of tickets already sold",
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
      values,
    );
    return result.rows[0];
  });

const deleteEvent = async (id: number, user: AuthUser) =>
  withTransaction(async (client) => {
    const found = await client.query(
      `SELECT id, organizer_id FROM events WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const event = found.rows[0];
    if (!event) throw new AppError(404, "Event not found");
    if (event.organizer_id !== user.id) {
      throw new AppError(403, "Forbidden: you can only delete your own events");
    }

    const confirmed = await client.query(
      `SELECT 1 FROM bookings WHERE event_id = $1 AND status = 'confirmed' LIMIT 1`,
      [id],
    );
    if (confirmed.rowCount && confirmed.rowCount > 0) {
      throw new AppError(
        400,
        "Cannot delete an event that has confirmed bookings",
      );
    }

    // Remaining cancelled bookings are removed by ON DELETE CASCADE.
    await client.query(`DELETE FROM events WHERE id = $1`, [id]);
  });

export const eventService = {
  createEvent,
  getAllEvents,
  getEventById,
  updateEvent,
  deleteEvent,
};
