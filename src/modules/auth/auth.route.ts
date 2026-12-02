import { Router } from "express";
import { validateBody } from "../../middleware/validate.middleware";
import { authController } from "./auth.controller";
import { loginSchema, signupSchema } from "./auth.validation";

const router = Router();

// /api/v1/auth
router.post("/signup", validateBody(signupSchema), authController.signup);
router.post("/login", validateBody(loginSchema), authController.login);

export const authRoute = router;
