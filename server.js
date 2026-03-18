const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const sqlite3 = require("sqlite3").verbose();
const fetch = (...args) =>
  import("node-fetch").then(({ default: fetchFn }) => fetchFn(...args));

const app = express();
const PORT = process.env.PORT || 3000;

// Use env var if provided, otherwise fall back to the key you shared.
const NEWS_API_KEY =
  process.env.NEWS_API_KEY || "fb7004e1c39d48d19569aacaae0ab5b4";

const dbPath = path.join(__dirname, "students.db");
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
  db.run(
    `CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      major TEXT NOT NULL,
      year TEXT NOT NULL,
      feedback TEXT,
      created_at TEXT NOT NULL
    )`
  );
});

app.use(cors());
app.use(express.json());

// Serve the static front-end (index.html, script.js, styles, assets)
app.use(express.static(path.join(__dirname)));

// Proxy endpoint for Tech & AI news
app.get("/news", async (req, res) => {
  try {
    if (!NEWS_API_KEY) {
      return res.status(500).json({
        error: "NEWS_API_KEY missing on server",
      });
    }

    const query =
      "artificial intelligence OR AI OR \"machine learning\" OR technology";

    const url =
      "https://newsapi.org/v2/everything?" +
      new URLSearchParams({
        q: query,
        language: "en",
        sortBy: "publishedAt",
        pageSize: "20",
      }).toString();

    const response = await fetch(url, {
      headers: {
        "X-Api-Key": NEWS_API_KEY,
      },
    });

    if (!response.ok) {
      const text = await response.text();
      return res.status(response.status).json({
        error: "NewsAPI error",
        status: response.status,
        body: text,
      });
    }

    const data = await response.json();
    res.json(data);
  } catch (err) {
    console.error("Error fetching news:", err);
    res.status(500).json({
      error: "Unable to fetch news from backend",
    });
  }
});

// Create Anam session token for the browser WebRTC SDK (do not expose API key)
app.get("/api/anam/session-token", async (req, res) => {
  try {
    let ANAM_API_KEY = process.env.ANAM_API_KEY || "";
    ANAM_API_KEY = ANAM_API_KEY.trim();
    // If user pasted the key including surrounding quotes, strip them.
    if (
      (ANAM_API_KEY.startsWith('"') && ANAM_API_KEY.endsWith('"')) ||
      (ANAM_API_KEY.startsWith("'") && ANAM_API_KEY.endsWith("'"))
    ) {
      ANAM_API_KEY = ANAM_API_KEY.slice(1, -1).trim();
    }
    const ANAM_PERSONA_ID =
      process.env.ANAM_PERSONA_ID ||
      "40e44c07-8274-4764-bef3-5059b9081be7";

    if (!ANAM_API_KEY) {
      return res.status(500).json({
        error: "ANAM_API_KEY missing on server",
      });
    }

    // Debug only: don't print the key itself.
    console.log(
      `[Anam] using ANAM_API_KEY length=${ANAM_API_KEY.length} personaId=${ANAM_PERSONA_ID}`
    );

    const response = await fetch("https://api.anam.ai/v1/auth/session-token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ANAM_API_KEY}`,
      },
      body: JSON.stringify({
        personaConfig: {
          personaId: ANAM_PERSONA_ID,
        },
      }),
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      return res.status(response.status).json({
        error: "Anam token request failed",
        status: response.status,
        body: data,
      });
    }

    return res.json({ sessionToken: data.sessionToken });
  } catch (err) {
    console.error("Anam session token error:", err);
    return res.status(500).json({ error: "Unable to create Anam session token" });
  }
});

// Student feedback API
app.post("/api/students", (req, res) => {
  const { name, phone, major, year, feedback } = req.body || {};
  if (!name || !phone || !major || !year) {
    return res.status(400).json({ error: "Missing required fields" });
  }
  const stmt = db.prepare(
    "INSERT INTO students (name, phone, major, year, feedback, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const createdAt = new Date().toISOString();
  stmt.run(
    name,
    phone,
    major,
    year,
    feedback || "",
    createdAt,
    function (err) {
      if (err) {
        console.error("Insert error:", err);
        return res.status(500).json({ error: "Database insert failed" });
      }
      res.status(201).json({
        id: this.lastID,
        name,
        phone,
        major,
        year,
        feedback: feedback || "",
        created_at: createdAt,
      });
    }
  );
});

app.get("/api/students", (req, res) => {
  db.all(
    "SELECT id, name, phone, major, year, feedback, created_at FROM students ORDER BY id DESC",
    (err, rows) => {
      if (err) {
        console.error("Select error:", err);
        return res.status(500).json({ error: "Database query failed" });
      }
      res.json(rows);
    }
  );
});

app.put("/api/students/:id", (req, res) => {
  const id = Number(req.params.id);
  const { name, phone, major, year, feedback } = req.body || {};
  if (!id || !name || !phone || !major || !year) {
    return res.status(400).json({ error: "Missing required fields" });
  }
  const stmt = db.prepare(
    "UPDATE students SET name = ?, phone = ?, major = ?, year = ?, feedback = ? WHERE id = ?"
  );
  stmt.run(
    name,
    phone,
    major,
    year,
    feedback || "",
    id,
    function (err) {
      if (err) {
        console.error("Update error:", err);
        return res.status(500).json({ error: "Database update failed" });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: "Student not found" });
      }
      res.json({ id, name, phone, major, year, feedback: feedback || "" });
    }
  );
});

app.delete("/api/students/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!id) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const stmt = db.prepare("DELETE FROM students WHERE id = ?");
  stmt.run(id, function (err) {
    if (err) {
      console.error("Delete error:", err);
      return res.status(500).json({ error: "Database delete failed" });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: "Student not found" });
    }
    res.json({ success: true });
  });
});

// Avatar endpoint (fallback mode works without any provider configured)
// When you add a real avatar provider, replace the fallback logic below.
app.post("/api/avatar/speak", async (req, res) => {
  const { text } = req.body || {};
  if (!text || typeof text !== "string" || !text.trim()) {
    return res.status(400).json({ error: "text is required" });
  }

  // Ensure photo.jpg exists for your UI (served statically by express.static).
  const photoPath = path.join(__dirname, "photo.jpg");
  const photoExists = fs.existsSync(photoPath);

  // Provider integration placeholder:
  // Set AVATAR_PROVIDER_URL and AVATAR_PROVIDER_API_KEY later to enable real video generation.
  const providerUrl = process.env.AVATAR_PROVIDER_URL;
  const providerKey = process.env.AVATAR_PROVIDER_API_KEY;
  if (!providerUrl || !providerKey) {
    return res.json({
      fallback: "tts",
      avatarImageUrl: "/photo.jpg",
      photoExists,
    });
  }

  // Real provider integration requires provider-specific payload/response format.
  // We'll implement it once you tell me the provider you found and share their docs snippet.
  return res.status(501).json({
    error:
      "Avatar provider configured, but provider integration is not implemented yet. Send provider name/docs.",
    fallback: "tts",
    avatarImageUrl: "/photo.jpg",
    photoExists,
  });
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});

