require("dotenv").config();
const mongoose = require("mongoose");
const ParkingSlot = require("./models/ParkingSlot");

const locations = [
  { name: "City Mall", address: "City Mall, Main Market", prefix: "C" },
  { name: "University Campus", address: "University Main Gate", prefix: "U" },
  { name: "Railway Station", address: "Station Road", prefix: "R" },
  { name: "Central Business Hub", address: "Business District", prefix: "B" }
];

async function seed() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is required.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    dbName: "Parkease"
  });

  try {
    const operations = [];

    for (const location of locations) {
      for (let number = 1; number <= 20; number++) {
        const vehicleType =
          number <= 10 ? "Car" :
          number <= 16 ? "Bike" : "EV";

        const slotNumber =
          `${location.prefix}-${String(number).padStart(2, "0")}`;

        operations.push({
          updateOne: {
            filter: {
              slotNumber,
              location: location.name
            },
            update: {
              $setOnInsert: {
                slotNumber,
                location: location.name,
                address: location.address,
                vehicleType,
                pricePerHour:
                  vehicleType === "Car" ? 30 :
                  vehicleType === "Bike" ? 15 : 40,
                status: "available",
                features:
                  vehicleType === "EV"
                    ? ["EV Charging", "CCTV"]
                    : ["CCTV", "Security"]
              }
            },
            upsert: true
          }
        });
      }
    }

    const result = await ParkingSlot.bulkWrite(operations);

    const total = await ParkingSlot.countDocuments();

    console.log("Parking slot seeding completed!");
    console.log("New slots:", result.upsertedCount);
    console.log("Total slots in database:", total);

  } finally {
    await mongoose.disconnect();
  }
}

seed().catch(error => {
  console.error("Seed failed:", error.message);
  process.exitCode = 1;
});