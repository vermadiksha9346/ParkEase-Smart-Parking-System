const router = require("express").Router();
const ParkingSlot = require("../models/ParkingSlot");
const Booking = require("../models/Booking");
const { protect } = require("../middleware/auth");

router.get("/locations", async (req, res) => {
  try {
    const locations = await ParkingSlot.distinct("location", { status: "available" });
    res.json({ locations: locations.sort() });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

router.get("/", async (req, res) => {
  try {
    const { location, vehicleType, startTime, endTime } = req.query;
    const filter = { status: "available" };
    if (location && location !== "all") filter.location = location;
    if (vehicleType && vehicleType !== "all") filter.vehicleType = vehicleType;

    let slots = await ParkingSlot.find(filter).sort({ location: 1, slotNumber: 1 }).lean();
    if (startTime && endTime) {
      const start = new Date(startTime), end = new Date(endTime);
      if (isNaN(start) || isNaN(end) || end <= start) return res.status(400).json({ message: "Please select a valid time range." });
      const conflicts = await Booking.find({
        status: "confirmed", startTime: { $lt: end }, endTime: { $gt: start }
      }).select("slot").lean();
      const busyIds = new Set(conflicts.map(b => String(b.slot)));
      slots = slots.filter(s => !busyIds.has(String(s._id)));
    }
    res.json({ slots });
  } catch (err) { res.status(500).json({ message: "Could not load parking spaces.", error: err.message }); }
});

router.get("/:id", async (req, res) => {
  try {
    const slot = await ParkingSlot.findById(req.params.id);
    if (!slot) return res.status(404).json({ message: "Parking slot not found." });
    res.json({ slot });
  } catch (err) { res.status(400).json({ message: "Invalid slot ID." }); }
});

module.exports = router;
