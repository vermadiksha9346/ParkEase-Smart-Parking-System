const mongoose = require("mongoose");

const parkingSlotSchema = new mongoose.Schema({
  slotNumber: { type: String, required: true, trim: true },
  location: { type: String, required: true, trim: true },
  address: { type: String, default: "" },
  vehicleType: { type: String, enum: ["Car", "Bike", "EV"], required: true },
  pricePerHour: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ["available", "maintenance"], default: "available" },
  features: [{ type: String }],
  liveStatus: {
    occupied: { type: Boolean, default: false },
    updatedAt: { type: Date, default: Date.now }
  },
  bookingLock: {
    token: { type: String },
    expiresAt: { type: Date }
  }
}, { timestamps: true });

parkingSlotSchema.index({ location: 1, vehicleType: 1, status: 1 });
parkingSlotSchema.index({ slotNumber: 1, location: 1 }, { unique: true });

module.exports = mongoose.model("ParkingSlot", parkingSlotSchema);
