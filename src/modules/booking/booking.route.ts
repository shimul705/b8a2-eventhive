import { Router } from "express";
import { authenticate, authorize } from "../../middleware/auth.middleware";
import { validateBody } from "../../middleware/validate.middleware";
import { USER_ROLE } from "../../types";
import { bookingController } from "./booking.controller";
import { createBookingSchema } from "./booking.validation";

const router = Router();
const anyRole = authorize(USER_ROLE.attendee, USER_ROLE.organizer);

// /api/v1/bookings
router.post(
  "/",
  authenticate,
  anyRole,
  validateBody(createBookingSchema),
  bookingController.createBooking,
);
router.get("/", authenticate, anyRole, bookingController.getUserBookings);
router.patch(
  "/:id/cancel",
  authenticate,
  anyRole,
  bookingController.cancelBooking,
);

export const bookingRoute = router;
