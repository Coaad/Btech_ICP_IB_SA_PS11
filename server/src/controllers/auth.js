import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../config/env.js";
import Owner from "../models/Owner.js";

const setupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(72),
  waNumber: z.string().trim().optional().default("")
});

const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1)
});

const signToken = (owner) => jwt.sign(
  { ownerId: owner._id.toString(), email: owner.email },
  env.AUTH_JWT_SECRET,
  { expiresIn: "7d" }
);

export const setup = async (req, res) => {
  const input = setupSchema.parse(req.body);
  if (await Owner.exists()) {
    return res.status(409).json({
      success: false,
      error: { code: "SETUP_COMPLETE", message: "Owner setup has already been completed" }
    });
  }
  const passwordHash = await bcrypt.hash(input.password, 12);
  let owner;
  try {
    owner = await Owner.create({
      name: input.name,
      email: input.email,
      passwordHash,
      waNumber: input.waNumber,
      whitelist: input.waNumber ? [{ number: input.waNumber, role: "owner", requiresApproval: false }] : []
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.instanceKey) {
      return res.status(409).json({
        success: false,
        error: { code: "SETUP_COMPLETE", message: "Owner setup has already been completed" }
      });
    }
    throw error;
  }
  res.status(201).json({
    success: true,
    data: { accessToken: signToken(owner), owner: { id: owner._id, name: owner.name, email: owner.email } },
    message: "Owner setup completed"
  });
};

export const login = async (req, res) => {
  const input = loginSchema.parse(req.body);
  const owner = await Owner.findOne({ email: input.email });
  if (!owner || !(await bcrypt.compare(input.password, owner.passwordHash))) {
    return res.status(401).json({
      success: false,
      error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" }
    });
  }
  res.json({
    success: true,
    data: { accessToken: signToken(owner), owner: { id: owner._id, name: owner.name, email: owner.email } },
    message: "Login successful"
  });
};
