import { MongoClient } from "mongodb";

const MONGODB_URI = process.env.MONGODB_URI;
let client = null;
let db = null;

export async function connectDb() {
  if (db) return db;
  if (!MONGODB_URI) {
    throw new Error("MONGODB_URI is not set");
  }
  client = new MongoClient(MONGODB_URI);
  await client.connect();
  db = client.db("try-on");
  console.log("[DB] Connected to MongoDB (database: try-on)");
  return db;
}

export function getDb() {
  return db;
}

export async function closeDb() {
  if (client) {
    await client.close();
    client = null;
    db = null;
    console.log("[DB] Closed");
  }
}
