import cors from "cors";
import express, { type Application, type NextFunction, type Request, type Response } from "express";
import { initDB } from "./db";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware";
import { authRoute } from "./modules/auth/auth.route";
import { bookingRoute } from "./modules/booking/booking.route";
import { eventRoute } from "./modules/event/event.route";

const app: Application = express();

app.use(cors());
app.use(express.json());

// Make sure the tables exist before serving any request (runs once per process).
app.use(async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    await initDB();
    next();
  } catch (error) {
    next(error);
  }
});

app.get("/", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "EventHive API is running",
    data: null,
  });
});

app.use("/api/v1/auth", authRoute);
app.use("/api/v1/events", eventRoute);
app.use("/api/v1/bookings", bookingRoute);

app.use(notFoundHandler);
// Global error handling middleware (must be registered last)
app.use(errorHandler);

export default app;
