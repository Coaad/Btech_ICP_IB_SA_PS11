import { Router } from "express";
import { setup, login } from "../controllers/auth.js";

const router = Router();
router.post("/setup", setup);
router.post("/login", login);

export default router;
