import mongoose from "mongoose";
import QueueJob from "../models/QueueJob.js";
import { processJob } from "../orchestrator.js";

const activeOwners = new Set();
let workerTimer = null;

export async function enqueueJob(job) {
  const ownerId = new mongoose.Types.ObjectId(String(job.ownerId));
  const existing = await QueueJob.findOneAndUpdate(
    { ownerId, waMessageId: job.waMessageId },
    { $setOnInsert: { ...job, ownerId, status: "RECEIVED" } },
    { upsert: true, returnDocument: "after" }
  );
  return existing;
}

export async function resetStaleJobs() {
  const result = await QueueJob.updateMany(
    { status: "PROCESSING" },
    { $set: { status: "RECEIVED", error: null } }
  );
  return result.modifiedCount || 0;
}

export async function getQueueDepth(ownerId) {
  const filter = { status: { $in: ["RECEIVED", "PROCESSING"] } };
  if (ownerId) filter.ownerId = new mongoose.Types.ObjectId(String(ownerId));
  return QueueJob.countDocuments(filter);
}

async function processNext(ownerId) {
  if (activeOwners.has(String(ownerId))) return;
  activeOwners.add(String(ownerId));
  try {
    for (;;) {
      const job = await QueueJob.findOneAndUpdate(
        { ownerId, status: "RECEIVED" },
        { $set: { status: "PROCESSING" }, $inc: { attempts: 1 } },
        { sort: { createdAt: 1 }, returnDocument: "after" }
      );
      if (!job) return;

      try {
        await processJob({
          ownerId,
          waMessageId: job.waMessageId,
          from: job.from,
          kind: job.kind,
          text: job.text,
          audioPath: job.audioPath,
          receivedAt: job.receivedAt
        });
        job.status = "DONE";
        job.error = null;
      } catch (error) {
        job.status = "FAILED";
        job.error = error.message;
      }
      await job.save();
    }
  } finally {
    activeOwners.delete(String(ownerId));
  }
}

export function startQueueWorker(intervalMs = 500) {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(() => {
    QueueJob.distinct("ownerId", { status: "RECEIVED" })
      .then((ownerIds) => Promise.all(ownerIds.map((ownerId) => processNext(ownerId))))
      .catch((error) => console.error("Queue worker failed:", error));
  }, intervalMs);
  workerTimer.unref?.();
  return workerTimer;
}

export function stopQueueWorker() {
  if (!workerTimer) return;
  clearInterval(workerTimer);
  workerTimer = null;
}
