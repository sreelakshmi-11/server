import { getDb } from "./db.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  setOtp,
  setPendingRegistration,
  getAndDeleteOtp,
  getAndDeletePendingRegistration,
} from "./otp.js";
import { isMailConfigured, sendOtpEmail } from "./mail.js";

const USERS = "try-on-users";
const SALT_ROUNDS = 10;
const JWT_SECRET = process.env.JWT_SECRET || "virtual-tryon-secret-change-in-production";
const JWT_EXPIRES = process.env.JWT_EXPIRES || "7d";

function generateOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function register({ email, password, name }) {
  const db = getDb();
  if (!db) throw new Error("Database not connected");

  const normalized = email.trim().toLowerCase();
  const existing = await db.collection(USERS).findOne({ email: normalized });
  if (existing) {
    throw new Error("Email already registered");
  }

  const hash = await bcrypt.hash(password, SALT_ROUNDS);
  const useOtp = isMailConfigured() && getDb();

  if (useOtp) {
    const ok = await setPendingRegistration(normalized, {
      passwordHash: hash,
      name: name?.trim() || null,
    });
    if (!ok) throw new Error("Verification service unavailable. Try again.");
    const otp = generateOtp();
    const otpSaved = await setOtp(normalized, otp);
    if (!otpSaved) throw new Error("Verification service unavailable. Try again.");
    await sendOtpEmail(normalized, otp);
    return { pendingVerification: true, email: normalized };
  }

  const doc = {
    email: normalized,
    passwordHash: hash,
    name: name?.trim() || null,
    createdAt: new Date(),
  };
  const result = await db.collection(USERS).insertOne(doc);
  const user = {
    id: result.insertedId.toString(),
    email: doc.email,
    name: doc.name,
  };
  const token = jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES,
  });
  return { user, token };
}

export async function login({ email, password }) {
  const db = getDb();
  if (!db) throw new Error("Database not connected");

  const normalized = email.trim().toLowerCase();
  const doc = await db.collection(USERS).findOne({ email: normalized });
  if (!doc) {
    throw new Error("Invalid email or password");
  }

  const ok = await bcrypt.compare(password, doc.passwordHash);
  if (!ok) {
    throw new Error("Invalid email or password");
  }

  const user = {
    id: doc._id.toString(),
    email: doc.email,
    name: doc.name ?? undefined,
  };
  const token = jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES,
  });
  return { user, token };
}

export async function verifyEmailAndRegister({ email, otp }) {
  const db = getDb();
  if (!db) throw new Error("Database not connected");

  const normalized = email.trim().toLowerCase();
  const storedOtp = await getAndDeleteOtp(normalized);
  if (!storedOtp || storedOtp !== String(otp).trim()) {
    throw new Error("Invalid or expired verification code");
  }
  const pending = await getAndDeletePendingRegistration(normalized);
  if (!pending?.passwordHash) {
    throw new Error("Verification expired. Please sign up again.");
  }

  const existing = await db.collection(USERS).findOne({ email: normalized });
  if (existing) {
    throw new Error("Email already registered");
  }

  const doc = {
    email: normalized,
    passwordHash: pending.passwordHash,
    name: pending.name ?? null,
    createdAt: new Date(),
  };
  const result = await db.collection(USERS).insertOne(doc);
  const user = {
    id: result.insertedId.toString(),
    email: doc.email,
    name: doc.name,
  };
  const token = jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES,
  });
  return { user, token };
}

export function verifyToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    return payload;
  } catch {
    return null;
  }
}
