import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import env from "../config/env";
import { AppError } from "../utils/AppError";
import { USER_ROLE, type Role } from "../types";

const isRole = (value: unknown): value is Role =>
  value === USER_ROLE.attendee || value === USER_ROLE.organizer;

// Accepts both `Authorization: Bearer <token>` and `Authorization: <token>`.
const extractToken = (header: string | undefined): string | null => {
  if (!header) return null;
  const value = header.trim();
  const token = /^bearer\s+/i.test(value)
    ? value.replace(/^bearer\s+/i, "").trim()
    : value;
  return token.length > 0 && !/\s/.test(token) ? token : null;
};

// Authentication: verifies the JWT and attaches { id, role } to req.user.
export const authenticate = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const token = extractToken(req.headers.authorization);
  if (!token) {
    throw new AppError(401, "Unauthorized: missing or malformed token");
  }

  let decoded: string | jwt.JwtPayload;
  try {
    decoded = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"] });
  } catch {
    throw new AppError(401, "Unauthorized: invalid or expired token");
  }

  if (
    typeof decoded === "string" ||
    typeof decoded.id !== "number" ||
    !isRole(decoded.role)
  ) {
    throw new AppError(401, "Unauthorized: invalid token payload");
  }

  req.user = { id: decoded.id, role: decoded.role };
  next();
};

// Authorization (RBAC): must run after `authenticate`.
export const authorize =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      throw new AppError(401, "Unauthorized: authentication required");
    }
    if (!roles.includes(req.user.role)) {
      throw new AppError(
        403,
        "Forbidden: you do not have permission to perform this action",
      );
    }
    next();
  };
