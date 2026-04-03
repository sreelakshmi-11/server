import "dotenv/config";
import fs from "fs";
import https from "https";
import http from "http";
import express from "express";
import cors from "cors";
import { GoogleAuth } from "google-auth-library";
import { connectDb } from "./db.js";
import { register, login, verifyToken, verifyEmailAndRegister } from "./auth.js";
import { tryOnCentralizedAI } from "./centralized-ai.js";
import { getDb } from "./db.js";
import { checkLimit, getDailyCount, incrementCount } from "./usage.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "20mb" }));

// ─── Auth routes ─────────────────────────────────────────────────
app.post("/auth/register", async (req, res) => {
  try {
    const { email, password, name } = req.body;
    if (!email?.trim() || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters" });
    }
    const result = await register({ email, password, name });
    if (result.pendingVerification) {
      return res.json({ success: true, pendingVerification: true, email: result.email });
    }
    return res.json({ success: true, data: result });
  } catch (err) {
    if (err.message === "Email already registered") {
      return res.status(409).json({ error: err.message });
    }
    console.error("[Auth] Register error:", err.message);
    return res.status(500).json({ error: err.message || "Registration failed" });
  }
});

app.post("/auth/verify-email", async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email?.trim() || !otp) {
      return res.status(400).json({ error: "Email and verification code are required" });
    }
    const result = await verifyEmailAndRegister({ email: email.trim(), otp: String(otp).trim() });
    return res.json({ success: true, data: result });
  } catch (err) {
    if (
      err.message === "Invalid or expired verification code" ||
      err.message === "Verification expired. Please sign up again." ||
      err.message === "Email already registered"
    ) {
      const status = err.message === "Email already registered" ? 409 : 400;
      return res.status(status).json({ error: err.message });
    }
    console.error("[Auth] Verify-email error:", err.message);
    return res.status(500).json({ error: err.message || "Verification failed" });
  }
});

app.post("/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email?.trim() || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }
    const result = await login({ email, password });
    return res.json({ success: true, data: result });
  } catch (err) {
    if (err.message === "Invalid email or password") {
      return res.status(401).json({ error: err.message });
    }
    console.error("[Auth] Login error:", err.message);
    return res.status(500).json({ error: err.message || "Login failed" });
  }
});

app.get("/auth/me", (req, res) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
  return res.json({
    user: { id: payload.sub, email: payload.email },
  });
});

const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT;
const REGION = process.env.GOOGLE_CLOUD_REGION || "us-central1";
const MODEL_ID = "virtual-try-on-001";
const TRYON_PROVIDER = (process.env.TRYON_PROVIDER || "vertex").toLowerCase();
const TRYON_DAILY_LIMIT = parseInt(process.env.TRYON_DAILY_LIMIT || "10", 10);

function stripDataUrlPrefix(base64) {
  if (typeof base64 !== "string") return "";
  return base64.replace(/^data:image\/\w+;base64,/, "");
}

async function getAccessToken() {
  const auth = new GoogleAuth({
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  });
  const client = await auth.getClient();
  const tokenResponse = await client.getAccessToken();
  if (!tokenResponse.token) {
    throw new Error("Failed to obtain GCP access token");
  }
  return tokenResponse.token;
}

async function vertexVirtualTryOn(personBase64, garmentBase64) {
  const token = await getAccessToken();
  const url = `https://${REGION}-aiplatform.googleapis.com/v1/projects/${PROJECT_ID}/locations/${REGION}/publishers/google/models/${MODEL_ID}:predict`;

  const body = {
    instances: [
      {
        personImage: {
          image: { bytesBase64Encoded: stripDataUrlPrefix(personBase64) },
        },
        productImages: [
          {
            image: { bytesBase64Encoded: stripDataUrlPrefix(garmentBase64) },
          },
        ],
      },
    ],
    parameters: {
      sampleCount: 1,
      baseSteps: 32,
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Vertex API ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const prediction = data.predictions?.[0];
  if (!prediction?.bytesBase64Encoded) {
    throw new Error("Vertex API returned no image");
  }

  const mime = prediction.mimeType || "image/png";
  return `data:${mime};base64,${prediction.bytesBase64Encoded}`;
}

async function runTryOn(person_image, garment_image, garment_type = "top") {
  const useVertex =
    TRYON_PROVIDER === "vertex" ||
    (TRYON_PROVIDER === "vertex-first" && PROJECT_ID);

  if (useVertex && PROJECT_ID) {
    try {
      const image = await vertexVirtualTryOn(person_image, garment_image);
      return { image, provider: "vertex" };
    } catch (err) {
      if (TRYON_PROVIDER === "vertex") throw err;
      console.warn("[Try-on server] Vertex failed, falling back to Centralized AI:", err.message);
    }
  }

  const image = await tryOnCentralizedAI(
    person_image,
    garment_image,
    garment_type || "top"
  );
  return { image, provider: "centralized_ai" };
}

app.get("/usage", async (req, res) => {
  const email = (req.query.email || "").trim();
  if (!email) {
    return res.status(400).json({ error: "email query parameter is required" });
  }
  if (!getDb()) {
    return res.json({
      count: 0,
      limit: TRYON_DAILY_LIMIT,
      remaining: TRYON_DAILY_LIMIT,
      resetAt: null,
      message: "Rate limiting disabled (no MongoDB)",
    });
  }
  const count = await getDailyCount(email);
  const remaining = Math.max(0, TRYON_DAILY_LIMIT - count);
  const now = new Date();
  const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 1));
  return res.json({
    count,
    limit: TRYON_DAILY_LIMIT,
    remaining,
    resetAt: resetAt.toISOString(),
  });
});

app.post("/try-on", async (req, res) => {
  console.log("[Try-on server] POST /try-on received");
  try {
    const { person_image, garment_image, garment_type, email } = req.body;

    if (!person_image || !garment_image) {
      console.warn("[Try-on server] Missing person_image or garment_image");
      return res.status(400).json({
        error: "person_image and garment_image are required",
      });
    }

    if (getDb()) {
      const em = (email || "").trim();
      if (!em) {
        return res.status(400).json({
          error: "email is required for rate limiting",
        });
      }
      const { allowed, count, limit } = await checkLimit(em, TRYON_DAILY_LIMIT);
      if (!allowed) {
        console.warn(`[Try-on server] Rate limit exceeded: ${em} (${count}/${limit})`);
        return res.status(429).json({
          error: `Daily limit reached (${limit} images per day). Resets at midnight UTC.`,
          limit,
          count,
        });
      }
    }

    console.log(
      `[Try-on server] Provider config: ${TRYON_PROVIDER}`,
    );

    const result = await runTryOn(
      person_image,
      garment_image,
      garment_type
    );

    if (getDb() && email) {
      await incrementCount(email.trim());
    }

    console.log(`[Try-on server] Success: ${result.provider}`);
    return res.json({ image: result.image, provider: result.provider });
  } catch (err) {
    console.error("[Try-on server] Error:", err.message);
    return res.status(500).json({
      error: err.message || "Virtual try-on failed",
    });
  }
});

const PORT = process.env.PORT || 3030;
const SSL_CERT_PATH = process.env.SSL_CERT_PATH;
const SSL_KEY_PATH = process.env.SSL_KEY_PATH;

const server =
  SSL_CERT_PATH && SSL_KEY_PATH
    ? (() => {
      try {
        return https.createServer(
          {
            key: fs.readFileSync(SSL_KEY_PATH, "utf8"),
            cert: fs.readFileSync(SSL_CERT_PATH, "utf8"),
          },
          app
        );
      } catch (err) {
        console.error("[Try-on server] Failed to load SSL certs:", err.message);
        return http.createServer(app);
      }
    })()
    : http.createServer(app);

(async () => {
  if (process.env.MONGODB_URI) {
    try {
      await connectDb();
    } catch (err) {
      console.error("[Try-on server] MongoDB connect failed:", err.message);
    }
  } else {
    console.warn("[Try-on server] MONGODB_URI not set — auth (register/login) will fail");
  }

  server.listen(PORT, () => {
    const protocol = server instanceof https.Server ? "https" : "http";
    console.log(`[Try-on server] Listening on ${protocol}://localhost:${PORT}`);
    console.log(`[Try-on server] Provider: ${TRYON_PROVIDER}`);
    if (getDb()) {
      console.log(`[Try-on server] MongoDB rate limit: ${TRYON_DAILY_LIMIT} per email per day`);
    } else {
      console.warn("[Try-on server] MongoDB not connected — rate limiting disabled");
    }
    if (!PROJECT_ID && TRYON_PROVIDER !== "centralized_ai") {
      console.warn("[Try-on server] GOOGLE_CLOUD_PROJECT not set — Vertex will fail");
    }
    if (!process.env.CENTRALIZED_AI_URL && TRYON_PROVIDER !== "vertex") {
      console.warn("[Try-on server] CENTRALIZED_AI_URL not set — Centralized AI will fail");
    }
    if (!SSL_CERT_PATH || !SSL_KEY_PATH) {
      console.warn("[Try-on server] SSL certs not set — using HTTP");
    }
  });
})();
