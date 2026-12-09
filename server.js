const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const mongoose = require("mongoose");
const Booking = require("./models/Booking");
const ParkingSlot = require("./models/ParkingSlot");

const authRoutes = require("./routes/auth");
const slotRoutes = require("./routes/slots");
const bookingRoutes = require("./routes/bookings");
const adminRoutes = require("./routes/admin");

const app = express();
const allowedFrontendOrigins = new Set([
  "https://park-ease-smart-parking-system.vercel.app",
  "https://park-ease-smart-parking-system-kza3cc6js-parkease2.vercel.app",
  ...(process.env.FRONTEND_ORIGINS || "").split(",").map(origin => origin.trim()).filter(Boolean)
]);
function isAllowedFrontendOrigin(origin) {
  if (allowedFrontendOrigins.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:" &&
      parsed.origin === origin &&
      /^park-ease-smart-parking-system(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(parsed.hostname);
  } catch (_) {
    return false;
  }
}
app.use((req, res, next) => {
  const origin = req.headers.origin;
  res.vary("Origin");
  if (origin && !isAllowedFrontendOrigin(origin)) {
    return res.status(403).json({ message: "This website is not allowed to access the API." });
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});
app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    success: connected,
    app: "ParkEase",
    database: connected ? "connected" : "disconnected",
    readyState: mongoose.connection.readyState
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/slots", slotRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/admin", adminRoutes);

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

const PORT = process.env.PORT || 8000;
const { MONGO_URI, JWT_SECRET } = process.env;

if (!MONGO_URI) {
  console.error("MongoDB connection failed: MONGO_URI is required. Configure it in .env.");
  process.exit(1);
}
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error("Startup failed: JWT_SECRET must be configured with at least 32 characters.");
  process.exit(1);
}

mongoose.connection.on("disconnected", () => console.error("MongoDB connection lost."));
function safeMongoErrorMessage(error) {
  let message = String(error?.message || "Unknown MongoDB error")
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, "[MongoDB URI redacted]")
    .replace(/[A-Za-z0-9._%+-]+:[^@\s]+@/g, "[credentials redacted]@");
  try {
    const uri = new URL(process.env.MONGO_URI);
    [uri.hostname, decodeURIComponent(uri.username), decodeURIComponent(uri.password)]
      .filter(Boolean)
      .forEach(secret => { message = message.split(secret).join("[MongoDB connection detail redacted]"); });
  } catch (_) { /* Keep the sanitized message when the URI itself is malformed. */ }
  return message;
}

function logMongoError(label, error) {
  const name = error?.name || "MongoDBError";
  const code = error?.code ? ` (${error.code})` : "";
  console.error(`${label}: ${name}${code}: ${safeMongoErrorMessage(error)}`);
}

mongoose.connection.on("error", error => logMongoError("MongoDB connection error", error));

async function start() {
  try {
    await mongoose.connect(MONGO_URI, { dbName: "Parkease" });
    console.log(`MongoDB connected: ${mongoose.connection.name}`);
    const reconcileParkingState = async () => {
      const now = new Date();
      await Booking.updateMany({ status: "confirmed", endTime: { $lte: now } }, { $set: { status: "expired" } });
      const occupiedSlotIds = await Booking.distinct("slot", { status: "checked-in" });
      await ParkingSlot.updateMany({ _id: { $in: occupiedSlotIds }, status: "available" }, { $set: { "liveStatus.occupied": true, "liveStatus.updatedAt": now } });
      await ParkingSlot.updateMany({ "liveStatus.occupied": true, _id: { $nin: occupiedSlotIds } }, { $set: { "liveStatus.occupied": false, "liveStatus.updatedAt": now } });
    };
    await reconcileParkingState();
    setInterval(() => {
      reconcileParkingState().catch(error => console.error("Could not reconcile parking state:", error.name));
    }, 60000);
    app.listen(PORT, () => console.log(`ParkEase is running at http://localhost:${PORT}`));
  } catch (error) {
    logMongoError("MongoDB connection failed", error);
    process.exit(1);
  }
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status || error.statusCode || 500;
  res.status(status).json({ message: status < 500 ? "Invalid request." : "An unexpected server error occurred." });
});

start();
