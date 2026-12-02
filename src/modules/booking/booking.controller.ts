import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError";
import { parseId } from "../../utils/parseId";
import sendResponse from "../../utils/sendResponse";
import { bookingService } from "./booking.service";

const currentUser = (req: Request) => {
  if (!req.user) throw new AppError(401, "Unauthorized");
  return req.user;
};

const createBooking = async (req: Request, res: Response) => {
  const data = await bookingService.createBooking(currentUser(req), req.body);
  sendResponse(res, {
    statusCode: 201,
    message: "Tickets booked successfully",
    data,
  });
};

const getUserBookings = async (req: Request, res: Response) => {
  const data = await bookingService.getUserBookings(currentUser(req).id);
  sendResponse(res, {
    statusCode: 200,
    message: "Bookings retrieved successfully",
    data,
  });
};

const cancelBooking = async (req: Request, res: Response) => {
  const data = await bookingService.cancelBooking(
    parseId(req.params.id),
    currentUser(req),
  );
  sendResponse(res, {
    statusCode: 200,
    message: "Booking cancelled successfully",
    data,
  });
};

export const bookingController = {
  createBooking,
  getUserBookings,
  cancelBooking,
};
