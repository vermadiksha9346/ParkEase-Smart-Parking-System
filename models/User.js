const mongoose = require("mongoose");

const vehicleSchema = new mongoose.Schema({
  registrationNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
  type: { type: String, enum: ["Car", "Bike", "EV"], required: true },
  make: { type: String, trim: true, maxlength: 60, default: "" },
  model: { type: String, trim: true, maxlength: 60, default: "" },
  color: { type: String, trim: true, maxlength: 30, default: "" },
  nickname: { type: String, trim: true, maxlength: 40, default: "" }
}, { timestamps: true });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  phone: { type: String, default: "" },
  vehicles: { type: [vehicleSchema], default: [] },
  favoriteLocations: [{ type: String, trim: true }],
  role: { type: String, enum: ["user", "admin"], default: "user" }
}, { timestamps: true });

module.exports = mongoose.model("User", userSchema);
