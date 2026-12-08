const router = require("express").Router();
const { randomUUID } = require("crypto");
const ParkingSlot = require("../models/ParkingSlot");
const Booking = require("../models/Booking");
const User = require("../models/User");
const { protect, adminOnly } = require("../middleware/auth");
const { canCancelBooking } = require("../lib/bookingRules");

router.use(protect, adminOnly);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slotFields(body) {
  const allowed = ["slotNumber", "location", "address", "vehicleType", "pricePerHour", "status", "features"];
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  return Object.fromEntries(allowed.filter(key => body[key] !== undefined).map(key => [key, body[key]]));
}

router.get("/stats", async (req, res) => {
  try {
    const now = new Date();
    const period = req.query.period || "week";
    if (!["day", "week", "month"].includes(period)) return res.status(400).json({ message: "Choose day, week or month analytics." });
    const periods = { day: { count: 24, unit: "hour", step: 60 * 60 * 1000 }, week: { count: 7, unit: "day", step: 24 * 60 * 60 * 1000 }, month: { count: 12, unit: "month", step: null } };
    const config = periods[period];
    const from = new Date(now);
    if (period === "day") from.setMinutes(0, 0, 0), from.setHours(from.getHours() - config.count + 1);
    else if (period === "week") from.setHours(0, 0, 0, 0), from.setDate(from.getDate() - config.count + 1);
    else from.setDate(1), from.setHours(0, 0, 0, 0), from.setMonth(from.getMonth() - config.count + 1);
    const [totalUsers, totalSlots, maintenanceSlots, availableSlotIds, liveOccupiedSlots, activeBookings, upcomingBookings, completedBookings, cancelledBookings, expiredBookings, currentBookings, revenue, locations, recentBookings, analytics] = await Promise.all([
      User.countDocuments({ role: "user" }),
      ParkingSlot.countDocuments(),
      ParkingSlot.countDocuments({ status: "maintenance" }),
      ParkingSlot.find({ status: "available", "liveStatus.occupied": { $ne: true } }).distinct("_id"),
      ParkingSlot.find({ "liveStatus.occupied": true }).distinct("_id"),
      Booking.countDocuments({ $or: [{ status: "checked-in" }, { status: "confirmed", startTime: { $lte: now }, endTime: { $gt: now } }] }),
      Booking.countDocuments({ status: "confirmed", startTime: { $gt: now }, endTime: { $gt: now } }),
      Booking.countDocuments({ status: "completed" }),
      Booking.countDocuments({ status: "cancelled" }),
      Booking.countDocuments({ status: "expired" }),
      Booking.find({ status: { $in: ["confirmed", "checked-in"] }, startTime: { $lte: now }, endTime: { $gt: now } }).distinct("slot"),
      Booking.aggregate([
        { $match: { status: { $in: ["confirmed", "checked-in", "completed"] } } },
        { $group: { _id: null, total: { $sum: { $ifNull: ["$finalCharge", "$totalAmount"] } } } }
      ]),
      ParkingSlot.find().select("location status liveStatus.occupied").lean(),
      Booking.find().sort({ createdAt: -1 }).limit(8).select("slotSnapshot vehicleNumber status totalAmount createdAt").lean(),
      Booking.aggregate([
        { $match: { createdAt: { $gte: from }, status: { $in: ["confirmed", "checked-in", "completed"] } } },
        { $group: { _id: { $dateTrunc: { date: "$createdAt", unit: config.unit } }, bookings: { $sum: 1 }, revenue: { $sum: { $ifNull: ["$finalCharge", "$totalAmount"] } } } },
        { $sort: { _id: 1 } }
      ])
    ]);
    const occupiedIds = new Set([...liveOccupiedSlots, ...currentBookings].map(String));
    res.json({
      totalUsers,
      users: totalUsers,
      totalSlots,
      maintenanceSlots,
      availableSlots: availableSlotIds.filter(id => !occupiedIds.has(String(id))).length,
      occupiedSlots: occupiedIds.size,
      occupancyPercent: totalSlots ? Math.round(occupiedIds.size / totalSlots * 100) : 0,
      activeBookings,
      upcomingBookings,
      completedBookings,
      cancelledBookings,
      expiredBookings,
      revenue: revenue[0]?.total || 0,
      analytics: { period, from, points: analytics },
      occupancyByLocation: Object.values(locations.reduce((acc, slot) => {
        const key = slot.location;
        if (!acc[key]) acc[key] = { location: key, total: 0, occupied: 0, available: 0 };
        acc[key].total++;
        if (slot.status !== "available" || occupiedIds.has(String(slot._id))) acc[key].occupied++;
        else acc[key].available++;
        return acc;
      }, {})),
      recentBookings
    });
  } catch (error) {
    res.status(500).json({ message: "Could not load dashboard statistics." });
  }
});

router.get("/reports/bookings.csv", async (req, res) => {
  try {
    const bookings = await Booking.find().sort({ createdAt: -1 }).populate("user", "name email").lean();
    const cell = value => {
      const safe = String(value ?? "").replace(/[\r\n]+/g, " ");
      return `"${(/^[=+@\-]/.test(safe) ? `'${safe}` : safe).replace(/"/g, '""')}"`;
    };
    const rows = [["Booking ID", "User", "Email", "Location", "Slot", "Vehicle", "Start", "End", "Status", "Amount", "Final charge"], ...bookings.map(b => [b._id, b.user?.name, b.user?.email, b.slotSnapshot?.location, b.slotSnapshot?.slotNumber, b.vehicleNumber, b.startTime?.toISOString(), b.endTime?.toISOString(), b.status, b.totalAmount, b.finalCharge])];
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="parkease-bookings.csv"');
    res.send(rows.map(row => row.map(cell).join(",")).join("\r\n"));
  } catch (error) { res.status(500).json({ message: "Could not generate the bookings report." }); }
});

router.get("/slots", async (req, res) => {
  try {
    const slots = await ParkingSlot.find().select("-bookingLock").sort({ location: 1, slotNumber: 1 }).lean();
    res.json({ slots });
  } catch (error) {
    res.status(500).json({ message: "Could not load parking slots." });
  }
});

router.post("/slots", async (req, res) => {
  try {
    const slot = await ParkingSlot.create(slotFields(req.body));
    res.status(201).json({ slot });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "That slot number already exists at this location." });
    if (error.name === "ValidationError") return res.status(400).json({ message: "Please check the parking slot details." });
    res.status(500).json({ message: "Could not add the parking slot." });
  }
});

router.patch("/slots/:id", async (req, res) => {
  try {
    const fields = slotFields(req.body);
    if (!Object.keys(fields).length) return res.status(400).json({ message: "Provide at least one parking slot field to update." });
    if (fields.status === "maintenance") {
      const active = await Booking.exists({ slot: req.params.id, status: { $in: ["confirmed", "checked-in"] }, endTime: { $gt: new Date() } });
      if (active) return res.status(409).json({ message: "This slot has an active or upcoming booking and cannot be moved to maintenance yet." });
    }
    const slot = await ParkingSlot.findOneAndUpdate({
      _id: req.params.id,
      $or: [
        { "bookingLock.expiresAt": { $exists: false } },
        { "bookingLock.expiresAt": { $lte: new Date() } }
      ]
    }, { $set: fields }, { new: true, runValidators: true }).select("-bookingLock");
    if (!slot) {
      const exists = await ParkingSlot.exists({ _id: req.params.id });
      return res.status(exists ? 409 : 404).json({ message: exists ? "This slot is currently being reserved. Try again shortly." : "Slot not found." });
    }
    res.json({ slot });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "That slot number already exists at this location." });
    if (error.name === "CastError") return res.status(400).json({ message: "Invalid slot ID." });
    if (error.name === "ValidationError") return res.status(400).json({ message: "Please check the parking slot details." });
    res.status(500).json({ message: "Could not update the parking slot." });
  }
});

router.delete("/slots/:id", async (req, res) => {
  const lockToken = randomUUID();
  let lockedSlotId;
  try {
    const slot = await ParkingSlot.findOneAndUpdate({
      _id: req.params.id,
      $or: [
        { "bookingLock.expiresAt": { $exists: false } },
        { "bookingLock.expiresAt": { $lte: new Date() } }
      ]
    }, { $set: { "bookingLock.token": lockToken, "bookingLock.expiresAt": new Date(Date.now() + 120000) } }, { new: true });
    if (!slot) {
      const exists = await ParkingSlot.exists({ _id: req.params.id });
      return res.status(exists ? 409 : 404).json({ message: exists ? "This slot is currently being reserved. Try again shortly." : "Slot not found." });
    }
    lockedSlotId = slot._id;
    const active = await Booking.exists({ slot: slot._id, status: { $in: ["confirmed", "checked-in"] }, endTime: { $gt: new Date() } });
    if (active) return res.status(409).json({ message: "Cannot delete a slot with an active or upcoming booking." });
    const removed = await ParkingSlot.findOneAndDelete({ _id: slot._id, "bookingLock.token": lockToken });
    if (!removed) return res.status(409).json({ message: "This slot changed during deletion. Please try again." });
    res.json({ message: "Slot deleted." });
  } catch (error) {
    if (error.name === "CastError") return res.status(400).json({ message: "Invalid slot ID." });
    res.status(500).json({ message: "Could not delete the parking slot." });
  } finally {
    if (lockedSlotId) {
      try {
        await ParkingSlot.updateOne(
          { _id: lockedSlotId, "bookingLock.token": lockToken },
          { $unset: { bookingLock: 1 } }
        );
      } catch (error) {
        console.error("Could not release a parking slot lock:", error.message);
      }
    }
  }
});

router.get("/bookings", async (req, res) => {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== "all") {
      if (!["confirmed", "checked-in", "cancelled", "completed", "expired"].includes(req.query.status)) return res.status(400).json({ message: "Invalid booking status." });
      filter.status = req.query.status;
    }
    if (req.query.search) {
      if (typeof req.query.search !== "string" || req.query.search.length > 100) return res.status(400).json({ message: "Search text is too long." });
      const search = new RegExp(escapeRegex(req.query.search.trim()), "i");
      const users = await User.find({ $or: [{ name: search }, { email: search }] }).select("_id").lean();
      filter.$or = [
        { "slotSnapshot.slotNumber": search },
        { "slotSnapshot.location": search },
        { vehicleNumber: search },
        { user: { $in: users.map(user => user._id) } }
      ];
    }
    const bookings = await Booking.find(filter).sort({ createdAt: -1 })
      .populate("user", "name email")
      .populate("slot", "slotNumber location vehicleType")
      .lean();
    res.json({ bookings });
  } catch (error) {
    res.status(500).json({ message: "Could not load bookings." });
  }
});

router.patch("/bookings/:id/status", async (req, res) => {
  try {
    const status = req.body && req.body.status;
    if (!["cancelled"].includes(status)) return res.status(400).json({ message: "Only eligible upcoming bookings can be cancelled here. QR verification manages entry and exit." });
    const existing = await Booking.findById(req.params.id).select("status startTime slot");
    if (!existing) return res.status(404).json({ message: "Booking not found." });
    if (!canCancelBooking(existing.status, existing.startTime)) return res.status(409).json({ message: "Only upcoming confirmed bookings can be cancelled. Use QR entry and exit to manage active vehicles." });
    const booking = await Booking.findOneAndUpdate({ _id: req.params.id, status: "confirmed", startTime: { $gt: new Date() } }, { $set: { status } }, { new: true, runValidators: true });
    if (!booking) return res.status(404).json({ message: "Booking not found." });
    res.json({ booking });
  } catch (error) {
    if (error.name === "CastError") return res.status(400).json({ message: "Invalid booking ID." });
    res.status(500).json({ message: "Could not update booking status." });
  }
});

router.get("/users", async (req, res) => {
  try {
    const filter = {};
    if (req.query.search) {
      if (typeof req.query.search !== "string" || req.query.search.length > 100) return res.status(400).json({ message: "Search text is too long." });
      const search = new RegExp(escapeRegex(req.query.search.trim()), "i");
      filter.$or = [{ name: search }, { email: search }, { phone: search }];
    }
    const users = await User.find(filter).select("name email phone role createdAt").sort({ createdAt: -1 }).lean();
    res.json({ users });
  } catch (error) {
    res.status(500).json({ message: "Could not load users." });
  }
});

router.get("/vehicles", async (req, res) => {
  try {
    const users = await User.find().select("name email vehicles").lean();
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
    const pattern = search ? new RegExp(escapeRegex(search), "i") : null;
    const vehicles = users.flatMap(user => (user.vehicles || []).map(vehicle => ({
      ...vehicle,
      ownerName: user.name,
      ownerEmail: user.email
    }))).filter(vehicle => !pattern || [vehicle.registrationNumber, vehicle.type, vehicle.make, vehicle.model, vehicle.color, vehicle.nickname, vehicle.ownerName, vehicle.ownerEmail].some(value => pattern.test(String(value || ""))));
    res.json({ vehicles });
  } catch (error) { res.status(500).json({ message: "Could not load registered vehicles." }); }
});

module.exports = router;
