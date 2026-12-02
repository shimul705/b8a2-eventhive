import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError";
import { parseId } from "../../utils/parseId";
import sendResponse from "../../utils/sendResponse";
import { eventService } from "./event.service";

// req.user is always set by the `authenticate` middleware on protected routes.
const currentUser = (req: Request) => {
  if (!req.user) throw new AppError(401, "Unauthorized");
  return req.user;
};

const createEvent = async (req: Request, res: Response) => {
  const data = await eventService.createEvent(currentUser(req).id, req.body);
  sendResponse(res, {
    statusCode: 201,
    message: "Event created successfully",
    data,
  });
};

const getAllEvents = async (req: Request, res: Response) => {
  const { search } = req.query;
  if (search !== undefined && typeof search !== "string") {
    throw new AppError(400, "Validation Error", [
      { field: "search", message: "Must be a string" },
    ]);
  }
  const term = search?.trim();

  const data = await eventService.getAllEvents(term ? term : undefined);
  sendResponse(res, {
    statusCode: 200,
    message: "Events retrieved successfully",
    data,
  });
};

const getEventById = async (req: Request, res: Response) => {
  const data = await eventService.getEventById(parseId(req.params.id));
  sendResponse(res, {
    statusCode: 200,
    message: "Event retrieved successfully",
    data,
  });
};

const updateEvent = async (req: Request, res: Response) => {
  const data = await eventService.updateEvent(
    parseId(req.params.id),
    currentUser(req),
    req.body,
  );
  sendResponse(res, {
    statusCode: 200,
    message: "Event updated successfully",
    data,
  });
};

const deleteEvent = async (req: Request, res: Response) => {
  await eventService.deleteEvent(parseId(req.params.id), currentUser(req));
  sendResponse(res, {
    statusCode: 200,
    message: "Event deleted successfully",
    data: null,
  });
};

export const eventController = {
  createEvent,
  getAllEvents,
  getEventById,
  updateEvent,
  deleteEvent,
};
