require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");
const ParkingSlot = require("./models/ParkingSlot");

const locations = [
  { name: "City Mall", address: "City Mall, Main Market" },
  { name: "University Campus", address: "University Main Gate" },
  { name: "Railway Station", address: "Station Road" },
  { name: "Central Business Hub", address: "Business District" }
];

async function seed() {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/parkease");
  await ParkingSlot.deleteMany({});
  const slots = [];
  locations.forEach((loc, li) => {
    for (let i = 1; i <= 6; i++) {
      const vehicleType = i <= 3 ? "Car" : (i <= 5 ? "Bike" : "EV");
      slots.push({
        slotNumber: `${["C", "U", "R", "B"][li]}-${String(i).padStart(2, "0")}`,
        location: loc.name, address: loc.address, vehicleType,
        pricePerHour: vehicleType === "Car" ? 30 : vehicleType === "Bike" ? 15 : 40,
        status: "available",
        features: vehicleType === "EV" ? ["EV Charging", "CCTV"] : ["CCTV", "Security"]
      });
    }
  });
  await ParkingSlot.insertMany(slots);

  const adminEmail = "admin@parkease.com";
  const existing = await User.findOne({ email: adminEmail });
  if (!existing) {
    await User.create({
      name: "ParkEase Admin", email: adminEmail,
      password: await bcrypt.hash("Admin@123", 10),
      role: "admin"
    });
  }
  console.log(`Seed complete: ${slots.length} parking slots created.`);
  console.log("Admin login: admin@parkease.com / Admin@123");
  await mongoose.disconnect();
}
seed().catch(err => { console.error(err); process.exit(1); });
