import { pool } from "../../config/db";
import { AppError } from "../../utils/AppError";
import { withTransaction } from "../../utils/transaction";
import type { AuthUser } from "../../types";
import type { CreateBookingInput } from "./booking.validation";

const BOOKING_COLUMNS = `id, event_id, attendee_id, tickets_booked,
  total_price, status, created_at, updated_at`;

const createBooking = async (user: AuthUser, payload: CreateBookingInput) =>
  withTransaction(async (client) => {
    const { event_id, tickets_booked } = payload;

    // 1. Find the event (row lock => no overselling under concurrent requests)
    const found = await client.query(
      `SELECT id, organizer_id, date, available_seats, price,
              (date <= NOW()) AS has_passed
         FROM events
        WHERE id = $1
          FOR UPDATE`,
      [event_id],
    );
    const event = found.rows[0];
    if (!event) throw new AppError(404, "Event not found");

    // 2. Organizers cannot book their own events
    if (event.organizer_id === user.id) {
      throw new AppError(403, "Organizers cannot book tickets for their own events");
    }

    // 3. Event must not have passed
    if (event.has_passed) {
      throw new AppError(400, "Cannot book tickets for an event that has already passed");
    }

    // 4. Enough seats?
    if (event.available_seats < tickets_booked) {
      throw new AppError(400, "Insufficient available seats for this event");
    }

    // 5 & 6. Decrement seats and create the booking (total_price = price * tickets)
    await client.query(
      `UPDATE events
          SET available_seats = available_seats - $1::int,
              updated_at = NOW()
        WHERE id = $2`,
      [tickets_booked, event_id],
    );

    const inserted = await client.query(
      `INSERT INTO bookings (event_id, attendee_id, tickets_booked, total_price, status)
       VALUES ($1::int, $2::int, $3::int, $4::numeric * $3::int, 'confirmed')
       RETURNING ${BOOKING_COLUMNS}`,
      [event_id, user.id, tickets_booked, event.price],
    );
    return inserted.rows[0];
  });

const getUserBookings = async (userId: number) => {
  const result = await pool.query(
    `SELECT b.id, b.tickets_booked, b.total_price, b.status, b.created_at,
            e.id AS event_id, e.title AS event_title,
            e.date AS event_date, e.location AS event_location
       FROM bookings b
       JOIN events e ON e.id = b.event_id
      WHERE b.attendee_id = $1
      ORDER BY b.created_at DESC, b.id DESC`,
    [userId],
  );

  return result.rows.map((row) => ({
    id: row.id,
    event: {
      id: row.event_id,
      title: row.event_title,
      date: row.event_date,
      location: row.event_location,
    },
    tickets_booked: row.tickets_booked,
    total_price: row.total_price,
    status: row.status,
    created_at: row.created_at,
  }));
};

const cancelBooking = async (bookingId: number, user: AuthUser) =>
  withTransaction(async (client) => {
    // 1. Booking must exist (404) and belong to the caller (403)
    const lookup = await client.query(
      `SELECT id, event_id, attendee_id FROM bookings WHERE id = $1`,
      [bookingId],
    );
    const found = lookup.rows[0];
    if (!found) throw new AppError(404, "Booking not found");
    if (found.attendee_id !== user.id) {
      throw new AppError(403, "Forbidden: you can only cancel your own bookings");
    }

    // Lock event first, then booking (same order as createBooking => no deadlocks)
    const eventResult = await client.query(
      `SELECT id, (date <= NOW()) AS has_passed FROM events WHERE id = $1 FOR UPDATE`,
      [found.event_id],
    );
    const bookingResult = await client.query(
      `SELECT id, tickets_booked, status FROM bookings WHERE id = $1 FOR UPDATE`,
      [bookingId],
    );
    const event = eventResult.rows[0];
    const booking = bookingResult.rows[0];
    if (!event || !booking) throw new AppError(404, "Booking not found");

    // 2. Already cancelled?
    if (booking.status === "cancelled") {
      throw new AppError(409, "Booking is already cancelled");
    }

    // 3. Event already started/passed?
    if (event.has_passed) {
      throw new AppError(
        400,
        "Cannot cancel a booking after the event has started",
      );
    }

    // 4. Cancel and return the seats
    const updated = await client.query(
      `UPDATE bookings
          SET status = 'cancelled', updated_at = NOW()
        WHERE id = $1
        RETURNING ${BOOKING_COLUMNS}`,
      [bookingId],
    );
    await client.query(
      `UPDATE events
          SET available_seats = available_seats + $1::int,
              updated_at = NOW()
        WHERE id = $2`,
      [booking.tickets_booked, event.id],
    );
    return updated.rows[0];
  });

export const bookingService = {
  createBooking,
  getUserBookings,
  cancelBooking,
};
