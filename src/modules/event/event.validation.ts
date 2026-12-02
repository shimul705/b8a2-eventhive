import { z } from "zod";

const MAX_INT4 = 2_147_483_647;

const text = (label: string, max: number) =>
  z
    .string(`${label} is required`)
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const ISO_LIKE =
  /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

// Accepts ISO-8601 date strings and normalises them to a UTC ISO string.
const date = z
  .string("Date is required")
  .trim()
  .refine((v) => ISO_LIKE.test(v) && !Number.isNaN(Date.parse(v)), {
    message: "Date must be a valid ISO 8601 date",
  })
  .transform((v) => new Date(v).toISOString());

const totalSeats = z
  .number("Total seats must be a number")
  .int("Total seats must be an integer")
  .min(1, "Total seats must be greater than 0")
  .max(MAX_INT4, "Total seats is too large");

const price = z
  .number("Price must be a number")
  .min(0, "Price must be 0 or greater")
  .max(99_999_999.99, "Price is too large")
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, {
    message: "Price must have at most 2 decimal places",
  });

export const createEventSchema = z.object({
  title: text("Title", 255),
  description: text("Description", 10_000),
  category: text("Category", 100),
  date,
  location: text("Location", 255),
  total_seats: totalSeats,
  price,
});

export const updateEventSchema = z
  .object({
    title: text("Title", 255),
    description: text("Description", 10_000),
    category: text("Category", 100),
    date,
    location: text("Location", 255),
    total_seats: totalSeats,
    price,
  })
  .partial()
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    message: "At least one updatable field is required",
  });

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
