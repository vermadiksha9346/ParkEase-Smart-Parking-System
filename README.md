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
- User booking history split into upcoming and completed/cancelled bookings, with live countdowns and QR passes.
- Automatic completion and slot release after booking expiry or cancellation.
- QR verified vehicle entry/exit, duplicate check-in protection, duration tracking and final charge calculation.
- Live availability refresh, location/vehicle/time filters, location/slot search and maximum hourly price filter.
- User favorite parking locations.
- Admin dashboard with database-backed statistics, location occupancy chart, recent bookings and QR check-in/check-out.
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

6. Open `.env`. For a local MongoDB service, use:

   ```env
   PORT=8000
   MONGO_URI=mongodb://127.0.0.1:27017/parkease
   JWT_SECRET=replace_with_at_least_32_random_characters
   SEED_ADMIN_EMAIL=admin@parkease.com
   SEED_ADMIN_PASSWORD=Admin@123
   ```

   For MongoDB Atlas, set `MONGO_URI` to your existing Atlas connection string; the application selects the existing `Parkease` database. `JWT_SECRET` must be at least 32 characters. Keep `.env` private and never commit or share database credentials.

7. Insert sample data:

   ```bash
   npm run seed
   ```

   The seed adds any missing demo slots and creates the admin only when the configured email is not already in use. It never deletes existing parking slots, users or bookings, and is safe to run again.

8. Start the website:

   ```bash
   npm run dev
   ```

   Or use `npm start`.

9. Open **http://localhost:8000** in Chrome.

## Admin demo account

- Email: `admin@parkease.com`
- Password: `Admin@123`

These are the seed defaults; override them with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `.env`. The seed hashes the password and does not replace an existing account. Change the demo password before using the project beyond a local demonstration.

## API endpoints

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | Live MongoDB connection status |
| POST | `/api/auth/register` | Public | Create a user account |
| POST | `/api/auth/login` | Public | Authenticate and issue a JWT |
| GET | `/api/auth/me` | User | Return the authenticated profile |
| PATCH | `/api/auth/profile` | User | Update account name and phone number |
| GET/POST | `/api/auth/vehicles` | User | List current account (via `/me`) or add a saved vehicle |
| PATCH/DELETE | `/api/auth/vehicles/:vehicleId` | Owner | Edit or remove a saved vehicle |
| POST | `/api/auth/logout` | User | Confirm logout (the browser also clears its JWT) |
| GET | `/api/slots/locations` | Public | List locations with available inventory |
| GET | `/api/slots` | Public | Search parking slots; accepts `location`, `vehicleType`, `startTime`, `endTime`, `search`, `maxPrice`, and `availability` |
| GET | `/api/slots/:id` | Public | Get parking slot details |
| POST | `/api/bookings` | User | Create a booking; server checks overlap and calculates price |
| GET | `/api/bookings/mine` | User | List only the authenticated user's bookings |
| GET | `/api/bookings/summary` | User | Return booking counts and completed-charge/booked-value summaries |
| GET | `/api/bookings/summary` | User | Return booking counts and recorded booking/charge totals |
| PATCH | `/api/bookings/:id/cancel` | Owner | Cancel an eligible future booking |
| POST | `/api/bookings/verify` | Admin | Verify a QR pass and record vehicle entry or exit |
| PATCH | `/api/auth/favorites` | User | Add or remove a favorite location |
| GET | `/api/admin/stats` | Admin | Database-backed user, slot, booking, revenue and location occupancy statistics |
| GET/POST | `/api/admin/slots` | Admin | List or add parking slots |
| PATCH/DELETE | `/api/admin/slots/:id` | Admin | Edit or delete a parking slot |
| GET | `/api/admin/bookings` | Admin | Search and filter booking records |
| PATCH | `/api/admin/bookings/:id/status` | Admin | Cancel an eligible upcoming booking; QR verification manages entry and exit |
| GET | `/api/admin/users` | Admin | Search registered user records (passwords are excluded) |
| GET | `/api/admin/vehicles` | Admin | Search the account vehicles registered in MongoDB |

Booking creation atomically acquires a short-lived lock on the parking-slot document before checking conflicts and inserting a booking. This serializes simultaneous requests for the same slot without requiring replica-set transactions, and the lock expires if the server stops unexpectedly.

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

## Additional user and admin features

- The user dashboard uses `/api/bookings/summary` for counts and completed charges. Saved vehicles are embedded in each user's existing document; older users continue to work with an empty vehicles list until they add one.
- User profile and vehicle endpoints: `PATCH /api/auth/profile`, `GET/POST /api/auth/vehicles`, and `PATCH/DELETE /api/auth/vehicles/:vehicleId`.
- `/api/slots` accepts `availability=available|all`; all mode marks occupied, booked-for-selected-time, and maintenance spaces as unavailable for booking.
- Admin vehicle inventory is available at `GET /api/admin/vehicles` and is protected by the admin router's role middleware.
- Confirmed no-show bookings expire to `expired`; checked-in bookings remain occupied until QR exit is verified. A periodic reconciliation repairs slot occupancy after interrupted entry/exit updates.
- Run the automated unit/schema checks with `npm test`. The tests do not connect to MongoDB or modify records.
