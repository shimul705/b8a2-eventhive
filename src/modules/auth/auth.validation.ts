import { z } from "zod";

const email = z
  .string("Email is required")
  .trim()
  .toLowerCase()
  .max(255, "Email must be at most 255 characters")
  .pipe(z.email("Invalid email address"));

export const signupSchema = z.object({
  name: z
    .string("Name is required")
    .trim()
    .min(1, "Name is required")
    .max(255, "Name must be at most 255 characters"),
  email,
  password: z
    .string("Password is required")
    .min(6, "Password must be at least 6 characters")
    .max(72, "Password must be at most 72 characters"),
  role: z
    .enum(["attendee", "organizer"], "Role must be either attendee or organizer")
    .optional(),
});

export const loginSchema = z.object({
  email,
  password: z.string("Password is required").min(1, "Password is required"),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
