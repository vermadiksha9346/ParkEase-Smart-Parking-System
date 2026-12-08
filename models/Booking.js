const mongoose = require("mongoose");

const bookingSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  slot: { type: mongoose.Schema.Types.ObjectId, ref: "ParkingSlot", required: true },
  slotSnapshot: {
    slotNumber: String,
    location: String,
    vehicleType: String,
    pricePerHour: Number
  },
  startTime: { type: Date, required: true },
  endTime: { type: Date, required: true },
  hours: { type: Number, required: true, min: 1 },
  totalAmount: { type: Number, required: true, min: 0 },
  vehicleNumber: { type: String, required: true, trim: true, uppercase: true },
  qrToken: { type: String, unique: true, sparse: true },
  checkedInAt: Date,
  checkedOutAt: Date,
  parkingDurationMinutes: { type: Number, min: 0 },
  finalCharge: { type: Number, min: 0 },
  status: { type: String, enum: ["confirmed", "checked-in", "cancelled", "completed", "expired"], default: "confirmed" }
}, { timestamps: true });

bookingSchema.index({ slot: 1, startTime: 1, endTime: 1, status: 1 });
bookingSchema.index({ createdAt: -1 });
bookingSchema.index({ user: 1 });

module.exports = mongoose.model("Booking", bookingSchema);
