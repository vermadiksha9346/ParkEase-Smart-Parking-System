# ParkEase — Smart Parking Slot Management System

ParkEase is a full-stack parking reservation website built with **Node.js, Express, MongoDB, Mongoose, HTML, CSS and JavaScript**. It is designed as a medium-level academic project and demonstrates the MongoDB syllabus concepts.

## Main user journey

1. Create an account or log in.
2. After successful login, the user reaches the parking dashboard (not the landing page).
3. Select location, vehicle type, date, start time and duration.
4. Search to see available parking spaces with hourly prices and features.
5. Select a space, enter the vehicle registration number and confirm.
6. Open **My bookings** to view or cancel a reservation.

## Features

- Registration and login with hashed passwords and JWT authentication.
- Location list loaded dynamically from MongoDB (seed creates four locations).
- Time-aware slot availability: overlapping confirmed bookings are excluded.
- Booking confirmation, price calculation and cancellation.
- User booking history.
- Admin dashboard with aggregate statistics and slot add/delete controls.
- Embedded booking-time `slotSnapshot` plus references to user and slot.
- Embedded `liveStatus` subdocument in parking slots.
- MongoDB indexes, query filters, aggregation pipeline and seed batch insertion.
- Responsive layout for desktop and mobile.

## Requirements

- Node.js (LTS recommended)
- MongoDB Community Server running locally, or a MongoDB Atlas connection string
- VS Code

## Setup in VS Code (Windows)

1. Extract `ParkEase_Smart_Parking.zip`.
2. Open VS Code → **File → Open Folder** → select the extracted `ParkEase_Smart_Parking` folder.
3. Open Terminal → New Terminal. Confirm the terminal path ends in `ParkEase_Smart_Parking`.
4. Install dependencies:

   ```bash
   npm install
   ```

5. Create your environment file by copying `.env.example` and naming the copy `.env`. In PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

6. Open `.env`. Keep the local MongoDB URI if MongoDB is running locally:

   ```env
   PORT=8000
   MONGO_URI=mongodb://127.0.0.1:27017/parkease
   JWT_SECRET=write_a_long_random_secret_here
   ```

   If you use MongoDB Atlas, replace `MONGO_URI` with your own connection string. Do not share your `.env` file or database password.

7. Insert sample data:

   ```bash
   npm run seed
   ```

   Expected result: `Seed complete: 24 parking slots created.`

8. Start the website:

   ```bash
   npm run dev
   ```

   Or use `npm start`.

9. Open **http://localhost:8000** in Chrome.

## Admin demo account

- Email: `admin@parkease.com`
- Password: `Admin@123`

Change this password before using the project beyond a local demonstration. The seed script creates the demo admin only if it does not already exist.

## MongoDB syllabus mapping

| Syllabus concept | Where it appears |
|---|---|
| Database and collections | `parkease` database; `users`, `parkingslots`, `bookings` collections |
| Embedded and normalized models | `models/ParkingSlot.js`, `models/Booking.js` |
| CRUD operations | Registration, booking, admin slot create/update/delete routes |
| Query operators | `routes/slots.js` uses filters; `routes/bookings.js` uses date-overlap conditions |
| Aggregation framework | `routes/admin.js` groups bookings and revenue by location |
| Indexing | Mongoose schema indexes in `ParkingSlot.js` and `Booking.js` |
| Batch processing | `seed.js` uses `insertMany()` |
| Java/Python integration | Optional extension described below |
| Replica sets and sharding | Setup/commands below; these are database deployment exercises, not enabled automatically by this local app |

## Useful mongosh commands

```javascript
use parkease

show collections

db.parkingslots.countDocuments()

db.parkingslots.find({ status: "available" }).pretty()

db.parkingslots.find({
  location: "City Mall",
  vehicleType: "Car",
  status: "available"
}).explain("executionStats")

db.bookings.aggregate([
  { $match: { status: { $in: ["confirmed", "completed"] } } },
  { $group: {
      _id: "$slotSnapshot.location",
      totalBookings: { $sum: 1 },
      totalRevenue: { $sum: "$totalAmount" }
  }},
  { $sort: { totalBookings: -1 } }
])

db.parkingslots.createIndex({ location: 1, vehicleType: 1, status: 1 })
db.bookings.createIndex({ user: 1 })
```

## Replica set practical (optional)

A replica set requires a MongoDB server started with replica-set configuration. For a local single-node practical, stop the MongoDB service first if it is already using the same data directory/port, then start a dedicated test instance with its own data directory:

```powershell
mkdir C:\data\parkease-rs
mongod --replSet parkeaseRS --port 27018 --dbpath C:\data\parkease-rs
```

In a second terminal:

```powershell
mongosh --port 27018
```

Then in mongosh:

```javascript
rs.initiate()
rs.status()
```

For the app to use this test instance, set `MONGO_URI` in `.env` to:

```env
MONGO_URI=mongodb://127.0.0.1:27018/parkease?replicaSet=parkeaseRS
```

Restart the app after changing `.env`. This is a local learning setup, not production high availability.

## Sharding practical (optional)

Sharding is a separate MongoDB deployment exercise and needs a config server, shard replica sets and `mongos`. Do not run `sh.enableSharding()` on a standalone server and assume that it has created a real sharded cluster. Once a proper sharded cluster is running, connect with `mongosh` through `mongos` and use a suitable shard key, for example:

```javascript
sh.enableSharding("parkease")
sh.shardCollection("parkease.bookings", { user: "hashed" })
sh.status()
```

## Optional Python integration practical

The main website does not require Python. To demonstrate Python integration separately, install PyMongo:

```bash
pip install pymongo
```

Create `python_report.py`:

```python
from pymongo import MongoClient

client = MongoClient("mongodb://127.0.0.1:27017/")
db = client["parkease"]

print("Total parking slots:", db.parkingslots.count_documents({}))
print("Available slots:", db.parkingslots.count_documents({"status": "available"}))

pipeline = [
    {"$match": {"status": {"$in": ["confirmed", "completed"]}}},
    {"$group": {
        "_id": "$slotSnapshot.location",
        "bookings": {"$sum": 1},
        "revenue": {"$sum": "$totalAmount"}
    }},
    {"$sort": {"bookings": -1}}
]
for row in db.bookings.aggregate(pipeline):
    print(row)
```

Run it with:

```bash
python python_report.py
```

## Important notes

- This is an academic/demo application. It does not process online payments or connect to physical parking sensors/barriers.
- Availability is calculated from confirmed booking time ranges. It is not a real sensor-based live feed.
- For a real deployment, add email verification, password reset, rate limiting, stronger admin account management, payment gateway integration, audit logs and production hosting.
