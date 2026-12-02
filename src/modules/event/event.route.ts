import { Router } from "express";
import { authenticate, authorize } from "../../middleware/auth.middleware";
import { validateBody } from "../../middleware/validate.middleware";
import { USER_ROLE } from "../../types";
import { eventController } from "./event.controller";
import { createEventSchema, updateEventSchema } from "./event.validation";

const router = Router();

// /api/v1/events
router.post(
  "/",
  authenticate,
  authorize(USER_ROLE.organizer),
  validateBody(createEventSchema),
  eventController.createEvent,
);
router.get("/", eventController.getAllEvents);
router.get("/:id", eventController.getEventById);
router.patch(
  "/:id",
  authenticate,
  authorize(USER_ROLE.organizer),
  validateBody(updateEventSchema),
  eventController.updateEvent,
);
router.delete(
  "/:id",
  authenticate,
  authorize(USER_ROLE.organizer),
  eventController.deleteEvent,
);

export const eventRoute = router;
