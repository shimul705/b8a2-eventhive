import type { Response } from "express";

interface SuccessPayload<T> {
  statusCode: number;
  message: string;
  data: T;
}

const sendResponse = <T>(res: Response, payload: SuccessPayload<T>) => {
  res.status(payload.statusCode).json({
    success: true,
    message: payload.message,
    data: payload.data,
  });
};

export default sendResponse;
