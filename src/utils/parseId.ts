import { AppError } from "./AppError";

const MAX_INT4 = 2_147_483_647;

// Validates a numeric path parameter such as :id (positive 32-bit integer).
export const parseId = (value: unknown, field = "id"): number => {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new AppError(400, "Validation Error", [
      { field, message: "Must be a positive integer" },
    ]);
  }
  const id = Number(value);
  if (id > MAX_INT4) {
    throw new AppError(400, "Validation Error", [
      { field, message: "Must be a positive integer" },
    ]);
  }
  return id;
};
