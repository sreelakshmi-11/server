import { getDb } from "./db.js";

const COLLECTION = "tryon_usage";

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

/** Get daily try-on count for email. Returns 0 if no DB or no record. */
export async function getDailyCount(email) {
  const db = getDb();
  if (!db) return 0;
  const doc = await db.collection(COLLECTION).findOne({
    email: normalizeEmail(email),
    date: todayKey(),
  });
  return doc ? doc.count : 0;
}

/** Check if email has exceeded daily limit (before generation). */
export async function checkLimit(email, limit) {
  const db = getDb();
  if (!db) return { allowed: true, count: 0, limit };
  const count = await getDailyCount(email);
  return { allowed: count < limit, count, limit };
}

/** Increment daily count after successful try-on. Call only after image is generated. */
export async function incrementCount(email) {
  const db = getDb();
  if (!db) return;
  const normalized = normalizeEmail(email);
  const date = todayKey();
  await db.collection(COLLECTION).updateOne(
    { email: normalized, date },
    { $inc: { count: 1 } },
    { upsert: true }
  );
}
