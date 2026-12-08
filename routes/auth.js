const router = require("express").Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { protect } = require("../middleware/auth");

function makeToken(user) {
  return jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "7d" });
}

router.post("/register", async (req, res) => {
  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) return res.status(400).json({ message: "Invalid account details." });
    const { name, email, password, phone = "" } = req.body;
    if (typeof name !== "string" || !name.trim() || typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({ message: "Name, email and password are required." });
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (name.trim().length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ message: "Enter a valid name and email address." });
    }
    if (password.length < 6 || password.length > 128) return res.status(400).json({ message: "Password must contain 6 to 128 characters." });
    if (typeof phone !== "string" || phone.length > 30) return res.status(400).json({ message: "Enter a valid phone number." });
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) return res.status(409).json({ message: "An account with this email already exists." });
    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({ name: name.trim(), email: normalizedEmail, password: hashed, phone: phone.trim() });
    res.status(201).json({ token: makeToken(user), user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "An account with this email already exists." });
    if (error.name === "ValidationError") return res.status(400).json({ message: "Please check the account details and try again." });
    res.status(500).json({ message: "Could not create account." });
  }
});

router.post("/login", async (req, res) => {
  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) return res.status(400).json({ message: "Enter your email and password." });
    const email = typeof req.body.email === "string" ? req.body.email.toLowerCase().trim() : "";
    const user = await User.findOne({ email });
    if (!user || typeof req.body.password !== "string" || !(await bcrypt.compare(req.body.password, user.password))) {
      return res.status(401).json({ message: "Incorrect email or password." });
    }
    res.json({ token: makeToken(user), user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    res.status(500).json({ message: "Login failed." });
  }
});

router.get("/me", protect, (req, res) => res.json({ user: req.user }));
router.patch("/profile", protect, async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : "";
  if (!name || name.length > 100 || phone.length > 30) return res.status(400).json({ message: "Enter a valid name and phone number." });
  try {
    const user = await User.findByIdAndUpdate(req.user._id, { $set: { name, phone } }, { new: true, runValidators: true }).select("-password");
    res.json({ user });
  } catch (error) { res.status(500).json({ message: "Could not update your profile." }); }
});
function vehicleFields(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const registrationNumber = typeof body?.registrationNumber === "string" ? body.registrationNumber.trim().toUpperCase() : "";
  const type = body?.type;
  const fields = { registrationNumber, type };
  for (const key of ["make", "model", "color", "nickname"]) fields[key] = typeof body[key] === "string" ? body[key].trim() : "";
  if (!registrationNumber || registrationNumber.length > 20 || !["Car", "Bike", "EV"].includes(type) || Object.values(fields).some(value => typeof value === "string" && value.length > 60)) return null;
  if (fields.color.length > 30 || fields.nickname.length > 40) return null;
  return fields;
}
router.get("/vehicles", protect, (req, res) => res.json({ vehicles: req.user.vehicles || [] }));
router.post("/vehicles", protect, async (req, res) => {
  const fields = vehicleFields(req.body);
  if (!fields) return res.status(400).json({ message: "Check the vehicle details and try again." });
  try {
    const user = await User.findById(req.user._id);
    if (user.vehicles.some(vehicle => vehicle.registrationNumber === fields.registrationNumber)) return res.status(409).json({ message: "That registration number is already saved." });
    user.vehicles.push(fields);
    await user.save();
    res.status(201).json({ vehicles: user.vehicles });
  } catch (error) { res.status(error.name === "ValidationError" ? 400 : 500).json({ message: "Could not save this vehicle." }); }
});
router.patch("/vehicles/:vehicleId", protect, async (req, res) => {
  const fields = vehicleFields(req.body);
  if (!fields) return res.status(400).json({ message: "Check the vehicle details and try again." });
  try {
    const user = await User.findById(req.user._id);
    const vehicle = user.vehicles.id(req.params.vehicleId);
    if (!vehicle) return res.status(404).json({ message: "Saved vehicle not found." });
    if (user.vehicles.some(item => item.id !== vehicle.id && item.registrationNumber === fields.registrationNumber)) return res.status(409).json({ message: "That registration number is already saved." });
    Object.assign(vehicle, fields);
    await user.save();
    res.json({ vehicles: user.vehicles });
  } catch (error) { res.status(error.name === "CastError" ? 400 : error.name === "ValidationError" ? 400 : 500).json({ message: "Could not update this vehicle." }); }
});
router.delete("/vehicles/:vehicleId", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    const vehicle = user.vehicles.id(req.params.vehicleId);
    if (!vehicle) return res.status(404).json({ message: "Saved vehicle not found." });
    vehicle.deleteOne();
    await user.save();
    res.json({ vehicles: user.vehicles });
  } catch (error) { res.status(error.name === "CastError" ? 400 : 500).json({ message: "Could not delete this vehicle." }); }
});
router.patch("/favorites", protect, async (req, res) => {
  const location = typeof req.body?.location === "string" ? req.body.location.trim() : "";
  if (!location || location.length > 120) return res.status(400).json({ message: "Choose a valid parking location." });
  try {
    const exists = (req.user.favoriteLocations || []).includes(location);
    const user = await User.findByIdAndUpdate(req.user._id,
      exists ? { $pull: { favoriteLocations: location } } : { $addToSet: { favoriteLocations: location } },
      { new: true }).select("favoriteLocations");
    res.json({ favoriteLocations: user.favoriteLocations });
  } catch (error) { res.status(500).json({ message: "Could not update favorite locations." }); }
});
router.post("/logout", protect, (req, res) => res.json({ message: "Logged out successfully." }));

module.exports = router;
