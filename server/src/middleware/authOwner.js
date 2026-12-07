import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import Owner from "../models/Owner.js";

export const authOwner = async (req, res, next) => {
  try {
    const header = req.get("authorization");
    const queryToken = req.query?.token;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : typeof queryToken === "string" ? queryToken : null;
    if (!token) {
      return res.status(401).json({
        success: false,
        error: { code: "UNAUTHENTICATED", message: "Missing bearer token" }
      });
    }
    const payload = jwt.verify(token, env.AUTH_JWT_SECRET);
    if (typeof payload !== "object" || !mongoose.isValidObjectId(payload.ownerId)) {
      return res.status(401).json({
        success: false,
        error: { code: "UNAUTHENTICATED", message: "Invalid or expired token" }
      });
    }
    const owner = await Owner.findById(payload.ownerId);
    if (!owner) throw Object.assign(new Error("Owner not found"), { statusCode: 401, code: "UNAUTHENTICATED" });
    req.owner = owner;
    req.ownerId = owner._id;
    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        error: { code: "UNAUTHENTICATED", message: "Invalid or expired token" }
      });
    }
    next(error);
  }
};
