
import mongoose from "mongoose";

export const connectDB = async (uri) => {
  try {
    const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
    console.log(`MongoDB Connected: ${conn.connection.host}`);
    return conn;
  } catch (error) {
    if (process.env.NODE_ENV === "production") throw error;

    const { MongoMemoryServer } = await import("mongodb-memory-server");
    const memoryServer = await MongoMemoryServer.create({
      instance: { dbName: "munim-ai" },
      replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    const conn = await mongoose.connect(memoryServer.getUri(), {
      serverSelectionTimeoutMS: 10000
    });
    console.log(`MongoDB development fallback: ${memoryServer.getUri()}`);
    return conn;
  }
};
