// backend/server.js
import express from "express";
import cors from "cors";
import multer from "multer";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import mime from "mime-types";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

// Multer storage
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ts = Date.now();
    const safe = file.originalname.replace(/\s+/g, "_");
    cb(null, `${ts}_${safe}`);
  }
});
const upload = multer({ storage });

// DB handle
let db;

// Health
app.get("/api/health", (_req, res) => res.json({ ok: true }));

// POST /api/recordings -> upload file (key = 'video')
app.post("/api/recordings", upload.single("video"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: "No file uploaded (key=video)." });
    const { filename, path: filepath, size } = req.file;
    const result = await db.run(
      `INSERT INTO recordings (filename, filepath, filesize) VALUES (?, ?, ?)`,
      [filename, filepath, size]
    );
    const inserted = await db.get(`SELECT * FROM recordings WHERE id = ?`, [result.lastID]);
    return res.status(201).json({ message: "Recording uploaded successfully", recording: inserted });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error while uploading." });
  }
});

// GET /api/recordings -> list recordings
app.get("/api/recordings", async (_req, res) => {
  try {
    const rows = await db.all(`SELECT * FROM recordings ORDER BY id DESC`);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error while listing recordings." });
  }
});

// GET /api/recordings/:id -> stream a file (supports Range)
app.get("/api/recordings/:id", async (req, res) => {
  try {
    const row = await db.get(`SELECT * FROM recordings WHERE id = ?`, [req.params.id]);
    if (!row || !fs.existsSync(row.filepath)) return res.status(404).json({ message: "Recording not found." });

    const stat = fs.statSync(row.filepath);
    const total = stat.size;
    const contentType = mime.lookup(row.filepath) || "video/webm";
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      const chunkSize = end - start + 1;

      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunkSize,
        "Content-Type": contentType
      });

      fs.createReadStream(row.filepath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "Content-Length": total, "Content-Type": contentType });
      fs.createReadStream(row.filepath).pipe(res);
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error while streaming recording." });
  }
});

// Serve uploads directory (dev convenience)
app.use("/uploads", express.static(uploadsDir));

// Initialize DB and start server
(async () => {
  db = await open({
    filename: path.join(__dirname, "database.db"),
    driver: sqlite3.Database
  });

  await db.exec(`
    CREATE TABLE IF NOT EXISTS recordings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT,
      filepath TEXT,
      filesize INTEGER,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  console.log("SQLite ready");
  app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`));
})();
