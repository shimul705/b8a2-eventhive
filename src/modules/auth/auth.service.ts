import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import { pool } from "../../config/db";
import env from "../../config/env";
import { AppError } from "../../utils/AppError";
import type { LoginInput, SignupInput } from "./auth.validation";

const SALT_ROUNDS = 10;
// Used to keep response time similar when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync("dummy-password", SALT_ROUNDS);

const signup = async (payload: SignupInput) => {
  const { name, email, password, role } = payload;
  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password, role)
       VALUES ($1, $2, $3, COALESCE($4, 'attendee'))
       RETURNING id, name, email, role, created_at, updated_at`,
      [name, email, hashedPassword, role ?? null],
    );
    return result.rows[0];
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new AppError(409, "Email already registered");
    }
    throw error;
  }
};

const login = async (payload: LoginInput) => {
  const { email, password } = payload;

  const result = await pool.query(
    `SELECT id, name, email, role, password FROM users WHERE email = $1`,
    [email],
  );
  const user = result.rows[0];

  const passwordMatches = await bcrypt.compare(
    password,
    user ? user.password : DUMMY_HASH,
  );

  // Same message for unknown email and wrong password
  if (!user || !passwordMatches) {
    throw new AppError(401, "Invalid email or password");
  }

  const token = jwt.sign({ id: user.id, role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as SignOptions["expiresIn"],
    algorithm: "HS256",
  });

  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
  };
};

export const authService = { signup, login };
