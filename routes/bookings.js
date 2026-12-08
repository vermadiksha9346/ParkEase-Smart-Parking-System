const router = require("express").Router();
const { randomUUID } = require("crypto");
const QRCode = require("qrcode");
const Booking = require("../models/Booking");
const ParkingSlot = require("../models/ParkingSlot");
const { protect, adminOnly } = require("../middleware/auth");
const { calculateBookingAmount, calculateFinalCharge } = require("../lib/bookingRules");
const LOCK_LEASE_MS = 120000;
const LOCK_REFRESH_MS = 30000;

router.use(protect);

router.post("/", async (req, res) => {
  let lockedSlotId;
  let lockToken;
  let lockHeartbeat;
  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) return res.status(400).json({ message: "Invalid booking details." });
    const { slotId, startTime, hours, vehicleNumber, vehicleId } = req.body;
    if (typeof slotId !== "string" || typeof startTime !== "string") {
      return res.status(400).json({ message: "A parking slot and start time are required." });
    }
    const start = new Date(startTime);
    const duration = Number(hours);
    if (Number.isNaN(start.getTime()) || start <= new Date() || !Number.isInteger(duration) || duration < 1 || duration > 24) {
      return res.status(400).json({ message: "Choose a future start time and a duration from 1 to 24 hours." });
    }
    let resolvedVehicleNumber = typeof vehicleNumber === "string" ? vehicleNumber.trim().toUpperCase() : "";
    let selectedVehicle = null;
    if (vehicleId) {
      selectedVehicle = req.user.vehicles?.id(vehicleId);
      if (!selectedVehicle) return res.status(400).json({ message: "Choose a saved vehicle from your account." });
      resolvedVehicleNumber = selectedVehicle.registrationNumber;
    }
    if (!resolvedVehicleNumber || resolvedVehicleNumber.length > 20) {
      return res.status(400).json({ message: "Enter a valid vehicle number (up to 20 characters)." });
    }
    const end = new Date(start.getTime() + duration * 60 * 60 * 1000);

    lockToken = randomUUID();
    const now = new Date();
    const slot = await ParkingSlot.findOneAndUpdate({
      _id: slotId,
      status: "available",
      "liveStatus.occupied": { $ne: true },
      $or: [
        { "bookingLock.expiresAt": { $exists: false } },
        { "bookingLock.expiresAt": { $lte: now } }
      ]
    }, {
      $set: { "bookingLock.token": lockToken, "bookingLock.expiresAt": new Date(now.getTime() + LOCK_LEASE_MS) }
    }, { new: true });

    if (!slot) {
      const exists = await ParkingSlot.exists({ _id: slotId, status: "available" });
      return res.status(exists ? 409 : 404).json({
        message: exists ? "This slot is being reserved or is currently occupied. Please try again." : "This parking slot is unavailable."
      });
    }
    lockedSlotId = slot._id;
    if (selectedVehicle && selectedVehicle.type !== slot.vehicleType) return res.status(400).json({ message: `This parking space is for ${slot.vehicleType} vehicles.` });
    lockHeartbeat = setInterval(() => {
      ParkingSlot.updateOne(
        { _id: lockedSlotId, "bookingLock.token": lockToken },
        { $set: { "bookingLock.expiresAt": new Date(Date.now() + LOCK_LEASE_MS) } }
      ).catch(error => console.error("Could not refresh a parking booking lock:", error.message));
    }, LOCK_REFRESH_MS);

    const conflict = await Booking.exists({
      slot: slot._id, status: { $in: ["confirmed", "checked-in"] },
      startTime: { $lt: end }, endTime: { $gt: start }
    });
    if (conflict) return res.status(409).json({ message: "This slot has just been booked for the selected time. Please choose another." });
    const lockHeld = await ParkingSlot.exists({ _id: lockedSlotId, "bookingLock.token": lockToken, "bookingLock.expiresAt": { $gt: new Date() } });
    if (!lockHeld) return res.status(409).json({ message: "The parking slot reservation timed out. Please try again." });

    const qrToken = randomUUID();
    const booking = await Booking.create({
      user: req.user._id, slot: slot._id,
      slotSnapshot: { slotNumber: slot.slotNumber, location: slot.location, vehicleType: slot.vehicleType, pricePerHour: slot.pricePerHour },
      startTime: start, endTime: end, hours: duration,
      totalAmount: calculateBookingAmount(slot.pricePerHour, duration), vehicleNumber: resolvedVehicleNumber, qrToken
    });
    const qrCode = await QRCode.toDataURL(`PARKEASE:${qrToken}`);
    res.status(201).json({ message: "Parking booked successfully.", booking: { ...booking.toObject(), qrCode } });
  } catch (error) {
    if (error.name === "CastError") return res.status(400).json({ message: "Invalid parking slot." });
    if (error.name === "ValidationError") return res.status(400).json({ message: "Please check the booking details." });
    res.status(500).json({ message: "Booking failed. Please try again." });
  } finally {
    if (lockHeartbeat) clearInterval(lockHeartbeat);
    if (lockedSlotId && lockToken) {
      try {
        await ParkingSlot.updateOne(
          { _id: lockedSlotId, "bookingLock.token": lockToken },
          { $unset: { bookingLock: 1 } }
        );
      } catch (error) {
        console.error("Could not release a parking booking lock:", error.message);
      }
    }
  }
});

router.get("/mine", async (req, res) => {
  try {
    const filter = { user: req.user._id };
    const allowedStatuses = ["confirmed", "checked-in", "completed", "cancelled", "expired"];
    if (req.query.status && req.query.status !== "all") {
      if (!allowedStatuses.includes(req.query.status)) return res.status(400).json({ message: "Choose a valid booking status." });
      filter.status = req.query.status;
    }
    if (req.query.search) {
      if (typeof req.query.search !== "string" || req.query.search.length > 80) return res.status(400).json({ message: "Search text is too long." });
      const escaped = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const search = new RegExp(escaped, "i");
      filter.$or = [{ vehicleNumber: search }, { "slotSnapshot.slotNumber": search }, { "slotSnapshot.location": search }];
    }
    const bookings = await Booking.find(filter).sort({ createdAt: -1 }).populate("slot", "slotNumber location vehicleType").lean();
    await Promise.all(bookings.filter(b => b.status !== "cancelled").map(async b => {
      if (!b.qrToken) {
        const updated = await Booking.findOneAndUpdate({ _id: b._id, $or: [{ qrToken: { $exists: false } }, { qrToken: null }] }, { $set: { qrToken: randomUUID() } }, { new: true }).select("qrToken");
        b.qrToken = updated?.qrToken || (await Booking.findById(b._id).select("qrToken")).qrToken;
      }
      if (b.qrToken) b.qrCode = await QRCode.toDataURL(`PARKEASE:${b.qrToken}`);
    }));
    res.json({ bookings });
  } catch (error) { res.status(500).json({ message: "Could not load your bookings." }); }
});

router.get("/summary", async (req, res) => {
  try {
    const now = new Date();
    const [total, active, upcoming, completed, expired, totals] = await Promise.all([
      Booking.countDocuments({ user: req.user._id }),
      Booking.countDocuments({ user: req.user._id, status: "checked-in" }),
      Booking.countDocuments({ user: req.user._id, status: "confirmed", startTime: { $gt: now } }),
      Booking.countDocuments({ user: req.user._id, status: "completed" }),
      Booking.countDocuments({ user: req.user._id, status: "expired" }),
      Booking.aggregate([
        { $match: { user: req.user._id, status: { $in: ["confirmed", "checked-in", "completed"] } } },
        { $group: { _id: null, paid: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, { $ifNull: ["$finalCharge", "$totalAmount"] }, 0] } }, booked: { $sum: "$totalAmount" } } }
      ])
    ]);
    res.json({ total, active, upcoming, completed, expired, paid: totals[0]?.paid || 0, booked: totals[0]?.booked || 0 });
  } catch (error) { res.status(500).json({ message: "Could not load your booking summary." }); }
});

router.patch("/:id/cancel", async (req, res) => {
  try {
    const booking = await Booking.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id, status: "confirmed", startTime: { $gt: new Date() } },
      { $set: { status: "cancelled" } },
      { new: true }
    );
    if (!booking) return res.status(404).json({ message: "Booking not found." });
    res.json({ message: "Booking cancelled.", booking });
  } catch (error) {
    if (error.name === "CastError") return res.status(400).json({ message: "Invalid booking ID." });
    res.status(500).json({ message: "Could not cancel booking." });
  }
});

router.post("/verify", adminOnly, async (req, res) => {
  try {
    const raw = typeof req.body?.qrToken === "string" ? req.body.qrToken.trim() : "";
    const qrToken = raw.startsWith("PARKEASE:") ? raw.slice(9) : raw;
    const action = req.body?.action;
    if (!qrToken || qrToken.length > 100 || !["entry", "exit"].includes(action)) return res.status(400).json({ message: "Provide a valid booking QR and entry or exit action." });
    const booking = await Booking.findOne({ qrToken }).populate("slot", "slotNumber location vehicleType pricePerHour");
    if (!booking) return res.status(404).json({ message: "Booking QR was not recognized." });
    const now = new Date();
    if (action === "entry") {
      if (!booking.slot) return res.status(409).json({ message: "This booking's parking slot is no longer available." });
      const entered = await Booking.findOneAndUpdate({
        _id: booking._id,
        status: "confirmed",
        startTime: { $lte: now },
        endTime: { $gt: now },
        checkedInAt: { $exists: false },
        checkedOutAt: { $exists: false }
      }, { $set: { status: "checked-in", checkedInAt: now } }, { new: true });
      if (!entered) return res.status(409).json({ message: "This booking is not valid for entry now or was already checked in." });
      let occupied;
      try {
        occupied = await ParkingSlot.findOneAndUpdate(
          { _id: booking.slot._id, status: "available", "liveStatus.occupied": { $ne: true } },
          { $set: { "liveStatus.occupied": true, "liveStatus.updatedAt": now } },
          { new: true }
        );
      } catch (error) {
        await Booking.updateOne({ _id: booking._id, status: "checked-in", checkedInAt: now }, { $set: { status: "confirmed" }, $unset: { checkedInAt: 1 } });
        throw error;
      }
      if (!occupied) {
        await Booking.updateOne({ _id: booking._id, status: "checked-in", checkedInAt: now }, { $set: { status: "confirmed" }, $unset: { checkedInAt: 1 } });
        return res.status(409).json({ message: "This parking slot is currently occupied or unavailable." });
      }
      booking.status = entered.status;
      booking.checkedInAt = entered.checkedInAt;
    } else {
      if (booking.status !== "checked-in" || !booking.checkedInAt) return res.status(409).json({ message: "This booking has no active vehicle entry to check out." });
      const parkingDurationMinutes = Math.max(1, Math.ceil((now - booking.checkedInAt) / 60000));
      const bookedHourlyRate = booking.slotSnapshot?.pricePerHour ?? booking.slot?.pricePerHour ?? 0;
      const finalCharge = calculateFinalCharge(parkingDurationMinutes, bookedHourlyRate);
      const exited = await Booking.findOneAndUpdate({ _id: booking._id, status: "checked-in" }, { $set: { checkedOutAt: now, parkingDurationMinutes, finalCharge, status: "completed" } }, { new: true });
      if (!exited) return res.status(409).json({ message: "This booking has already been checked out." });
      booking.checkedOutAt = exited.checkedOutAt;
      booking.parkingDurationMinutes = exited.parkingDurationMinutes;
      booking.finalCharge = exited.finalCharge;
      booking.status = exited.status;
      await ParkingSlot.updateOne({ _id: booking.slot?._id || booking.slot }, { $set: { "liveStatus.occupied": false, "liveStatus.updatedAt": now } });
    }
    res.json({ message: action === "entry" ? "Vehicle checked in." : "Vehicle checked out.", booking });
  } catch (error) {
    if (error.name === "ValidationError") return res.status(400).json({ message: "Booking could not be updated." });
    res.status(500).json({ message: "Could not verify this booking." });
  }
});

module.exports = router;
