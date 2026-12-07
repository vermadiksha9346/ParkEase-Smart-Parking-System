const router = require("express").Router();
const Booking = require("../models/Booking");
const ParkingSlot = require("../models/ParkingSlot");
const { protect } = require("../middleware/auth");

router.use(protect);

router.post("/", async (req, res) => {
  try {
    const { slotId, startTime, hours, vehicleNumber } = req.body;
    const slot = await ParkingSlot.findById(slotId);
    if (!slot || slot.status !== "available") return res.status(404).json({ message: "This parking slot is unavailable." });
    const start = new Date(startTime);
    const duration = Number(hours);
    if (isNaN(start) || start <= new Date() || !Number.isInteger(duration) || duration < 1 || duration > 24) {
      return res.status(400).json({ message: "Choose a future start time and a duration from 1 to 24 hours." });
    }
    if (!vehicleNumber || !vehicleNumber.trim()) return res.status(400).json({ message: "Vehicle number is required." });
    const end = new Date(start.getTime() + duration * 60 * 60 * 1000);
    const conflict = await Booking.findOne({
      slot: slot._id, status: "confirmed",
      startTime: { $lt: end }, endTime: { $gt: start }
    });
    if (conflict) return res.status(409).json({ message: "This slot has just been booked for the selected time. Please choose another." });

    const booking = await Booking.create({
      user: req.user._id, slot: slot._id,
      slotSnapshot: { slotNumber: slot.slotNumber, location: slot.location, vehicleType: slot.vehicleType, pricePerHour: slot.pricePerHour },
      startTime: start, endTime: end, hours: duration,
      totalAmount: slot.pricePerHour * duration, vehicleNumber
    });
    res.status(201).json({ message: "Parking booked successfully.", booking });
  } catch (err) { res.status(500).json({ message: "Booking failed.", error: err.message }); }
});

router.get("/mine", async (req, res) => {
  try {
    const bookings = await Booking.find({ user: req.user._id }).sort({ createdAt: -1 }).populate("slot", "slotNumber location vehicleType");
    res.json({ bookings });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

router.patch("/:id/cancel", async (req, res) => {
  try {
    const booking = await Booking.findOne({ _id: req.params.id, user: req.user._id });
    if (!booking) return res.status(404).json({ message: "Booking not found." });
    if (booking.status !== "confirmed") return res.status(400).json({ message: "Only confirmed bookings can be cancelled." });
    booking.status = "cancelled";
    await booking.save();
    res.json({ message: "Booking cancelled.", booking });
  } catch (err) { res.status(400).json({ message: "Could not cancel booking." }); }
});

module.exports = router;
