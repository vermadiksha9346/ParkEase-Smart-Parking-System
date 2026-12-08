const router = require("express").Router();
const ParkingSlot = require("../models/ParkingSlot");
const Booking = require("../models/Booking");
const { protect } = require("../middleware/auth");
const { classifySlotAvailability } = require("../lib/bookingRules");

router.get("/locations", async (req, res) => {
  try {
    const locations = await ParkingSlot.distinct("location", { status: "available" });
    res.json({ locations: locations.sort() });
  } catch (error) { res.status(500).json({ message: "Could not load parking locations." }); }
});

router.get("/", async (req, res) => {
  try {
    const { location, vehicleType, startTime, endTime, search, maxPrice } = req.query;
    const availability = req.query.availability || "available";
    if (!["available", "all"].includes(availability)) return res.status(400).json({ message: "Choose available or all parking spaces." });
    const filter = availability === "available" ? {
      status: "available",
      "liveStatus.occupied": { $ne: true },
      "bookingLock.expiresAt": { $not: { $gt: new Date() } }
    } : {};
    if (location && (typeof location !== "string" || location.length > 120)) {
      return res.status(400).json({ message: "Please choose a valid location." });
    }
    if (location && location !== "all") filter.location = location;
    if (search) {
      if (typeof search !== "string" || search.length > 100) return res.status(400).json({ message: "Search text is too long." });
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [{ location: new RegExp(escaped, "i") }, { slotNumber: new RegExp(escaped, "i") }];
    }
    if (maxPrice !== undefined && maxPrice !== "") {
      const price = Number(maxPrice);
      if (!Number.isFinite(price) || price < 0) return res.status(400).json({ message: "Enter a valid maximum price." });
      filter.pricePerHour = { $lte: price };
    }
    if (vehicleType && vehicleType !== "all") {
      if (!["Car", "Bike", "EV"].includes(vehicleType)) return res.status(400).json({ message: "Please choose a valid vehicle type." });
      filter.vehicleType = vehicleType;
    }

    if (Boolean(startTime) !== Boolean(endTime)) return res.status(400).json({ message: "Provide both a start and end time." });
    let start, end;
    if (startTime && endTime) {
      start = new Date(startTime);
      end = new Date(endTime);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
        return res.status(400).json({ message: "Please select a valid time range." });
      }
    }

    let slots = await ParkingSlot.find(filter).sort({ location: 1, slotNumber: 1 }).lean();
    let busyIds = new Set();
    if (start && end) {
      const conflicts = await Booking.find({
        status: { $in: ["confirmed", "checked-in"] }, startTime: { $lt: end }, endTime: { $gt: start }
      }).select("slot").lean();
      busyIds = new Set(conflicts.map(b => String(b.slot)));
    }
    if (availability === "available") slots = slots.filter(s => !busyIds.has(String(s._id)));
    else slots = slots.map(slot => ({ ...slot, availability: classifySlotAvailability(slot.status, slot.liveStatus?.occupied, busyIds.has(String(slot._id)) || slot.bookingLock?.expiresAt > new Date()) }));
    slots.forEach(slot => { delete slot.bookingLock; });
    res.json({ slots });
  } catch (error) { res.status(500).json({ message: "Could not load parking spaces." }); }
});

router.get("/:id", async (req, res) => {
  try {
    const slot = await ParkingSlot.findById(req.params.id).select("-bookingLock");
    if (!slot) return res.status(404).json({ message: "Parking slot not found." });
    res.json({ slot });
  } catch (error) { res.status(400).json({ message: "Invalid slot ID." }); }
});

module.exports = router;
