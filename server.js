require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const path = require("path");
const Booking = require("./models/Booking");

const authRoutes = require("./routes/auth");
const slotRoutes = require("./routes/slots");
const bookingRoutes = require("./routes/bookings");
const adminRoutes = require("./routes/admin");

const app = express();
app.use((req, res, next) => {
  res.setHeader(
    "Access-Control-Allow-Origin",
    "https://park-ease-smart-parking-system-kza3cc6js-parkease2.vercel.app"
  );

  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS"
  );

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );

  res.setHeader("Vary", "Origin");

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
mongoose.connection.on("error", error => console.error("MongoDB connection error:", error.name));

async function start() {
  try {
    await mongoose.connect(MONGO_URI, { dbName: "Parkease" });
    console.log(`MongoDB connected: ${mongoose.connection.name}`);
    await Booking.updateMany(
      { status: "confirmed", endTime: { $lte: new Date() } },
      { $set: { status: "completed" } }
    );
    setInterval(() => {
      Booking.updateMany(
        { status: "confirmed", endTime: { $lte: new Date() } },
        { $set: { status: "completed" } }
      ).catch(error => console.error("Could not complete expired bookings:", error.name));
    }, 60000);
    app.listen(PORT, () => console.log(`ParkEase is running at http://localhost:${PORT}`));
  } catch (error) {
    console.error("MongoDB connection failed:", error.name);
    process.exit(1);
  }
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status || error.statusCode || 500;
  res.status(status).json({ message: status < 500 ? "Invalid request." : "An unexpected server error occurred." });
});

start();
