import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError, type FieldError } from "../utils/AppError";

interface ErrorBody {
  success: false;
  message: string;
  errors?: FieldError[];
}

const send = (
  res: Response,
  status: number,
  message: string,
  errors?: FieldError[],
) => {
  const body: ErrorBody = { success: false, message };
  if (errors && errors.length > 0) body.errors = errors;
  res.status(status).json(body);
};

// Centralised error handler (4 arguments => Express treats it as error middleware).
// Express 5 forwards rejected promises from async handlers here automatically.
export const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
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
        message: i.message,
      })),
    );
  }

  const e = err as {
    code?: string;
    status?: number;
    type?: string;
    constraint?: string;
  };

  // Malformed JSON / body-parser errors
  if (e.type === "entity.parse.failed") {
    return send(res, 400, "Invalid JSON in request body");
  }
  if (typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    return send(res, e.status, "Invalid request");
  }

  // PostgreSQL errors (never leak raw SQL errors to the client)
  switch (e.code) {
    case "23505": // unique_violation
      return send(res, 409, "Resource already exists");
    case "23514": // check_violation
    case "22P02": // invalid_text_representation
    case "22003": // numeric_value_out_of_range
    case "22001": // string_data_right_truncation
    case "22007": // invalid_datetime_format
    case "22008": // datetime_field_overflow
      return send(res, 400, "Invalid input value");
    case "23503": // foreign_key_violation
      return send(res, 409, "Operation conflicts with related data");
    default:
      break;
  }

  console.error("Unhandled error:", err);
  return send(res, 500, "Internal Server Error");
};

export const notFoundHandler = (req: Request, res: Response) => {
  send(res, 404, `Route not found: ${req.method} ${req.originalUrl}`);
};
