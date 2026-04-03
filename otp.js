import { getDb } from "./db.js";

const OTP_COLLECTION = "auth_otp";
const PENDING_COLLECTION = "auth_pending";
const OTP_TTL_MS = 10 * 60 * 1000;  // 10 minutes
const PENDING_TTL_MS = 15 * 60 * 1000;  // 15 minutes

function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

async function ensureTtlIndex(collection, field = "expiresAt") {
  try {
    await collection.createIndex(
      { [field]: 1 },
      { expireAfterSeconds: 0, name: `ttl_${field}` }
    );
  } catch (err) {
    if (err.code !== 85 && err.code !== 86) {
      console.warn("[OTP] TTL index creation:", err.message);
    }
  }
}

/** Set OTP for email. Uses MongoDB. */
export async function setOtp(email, otp) {
  const db = getDb();
  if (!db) return false;
  const coll = db.collection(OTP_COLLECTION);
  await ensureTtlIndex(coll);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);
  await coll.updateOne(
    { email: normalizeEmail(email) },
    { $set: { code: otp, expiresAt } },
    { upsert: true }
  );
  return true;
}

/** Returns OTP if found and valid, then deletes it. */
export async function getAndDeleteOtp(email) {
  const db = getDb();
  if (!db) return null;
  const coll = db.collection(OTP_COLLECTION);
  const result = await coll.findOneAndDelete({ email: normalizeEmail(email) });
  const doc = result?.value ?? result;
  return doc?.code ?? null;
}

/** Store pending registration data. */
export async function setPendingRegistration(email, data) {
  const db = getDb();
  if (!db) return false;
  const coll = db.collection(PENDING_COLLECTION);
  await ensureTtlIndex(coll);
  const expiresAt = new Date(Date.now() + PENDING_TTL_MS);
  await coll.updateOne(
    { email: normalizeEmail(email) },
    { $set: { ...data, expiresAt } },
    { upsert: true }
  );
  return true;
}

/** Returns pending data if found and deletes it. */
export async function getAndDeletePendingRegistration(email) {
  const db = getDb();
  if (!db) return null;
  const coll = db.collection(PENDING_COLLECTION);
  const result = await coll.findOneAndDelete({ email: normalizeEmail(email) });
  const doc = result?.value ?? result;
  if (!doc?.passwordHash) return null;
  return {
    passwordHash: doc.passwordHash,
    name: doc.name ?? null,
  };
}
