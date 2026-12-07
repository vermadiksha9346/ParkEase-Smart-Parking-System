const router = require("express").Router();
const ParkingSlot = require("../models/ParkingSlot");
const Booking = require("../models/Booking");
const { protect, adminOnly } = require("../middleware/auth");

router.use(protect, adminOnly);

router.get("/stats", async (req, res) => {
  try {
    const [totalSlots, activeBookings, users, revenue] = await Promise.all([
      ParkingSlot.countDocuments(),
      Booking.countDocuments({ status: "confirmed" }),
      require("../models/User").countDocuments({ role: "user" }),
      Booking.aggregate([
        { $match: { status: { $in: ["confirmed", "completed"] } } },
        { $group: { _id: null, total: { $sum: "$totalAmount" } } }
      ])
    ]);
    const byLocation = await Booking.aggregate([
      { $match: { status: { $in: ["confirmed", "completed"] } } },
      { $group: { _id: "$slotSnapshot.location", totalBookings: { $sum: 1 }, totalRevenue: { $sum: "$totalAmount" } } },
      { $sort: { totalBookings: -1 } }
    ]);
    res.json({ totalSlots, activeBookings, users, revenue: revenue[0]?.total || 0, byLocation });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

router.post("/slots", async (req, res) => {
  try {
    const slot = await ParkingSlot.create(req.body);
    res.status(201).json({ slot });
  } catch (err) { res.status(400).json({ message: err.message }); }
});

router.patch("/slots/:id", async (req, res) => {
  try {
    const slot = await ParkingSlot.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!slot) return res.status(404).json({ message: "Slot not found." });
    res.json({ slot });
  } catch (err) { res.status(400).json({ message: err.message }); }
});

router.delete("/slots/:id", async (req, res) => {
  try {
    const active = await Booking.exists({ slot: req.params.id, status: "confirmed", endTime: { $gt: new Date() } });
    if (active) return res.status(409).json({ message: "Cannot delete a slot with an active booking." });
    await ParkingSlot.findByIdAndDelete(req.params.id);
    res.json({ message: "Slot deleted." });
  } catch (err) { res.status(400).json({ message: err.message }); }
});

module.exports = router;
