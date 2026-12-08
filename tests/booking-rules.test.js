const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../models/User");
const Booking = require("../models/Booking");
const { adminOnly } = require("../middleware/auth");
const adminRouter = require("../routes/admin");
const { getEntryView } = require("../public/navigation");
const { calculateBookingAmount, calculateFinalCharge, shouldExpireBooking, canCancelBooking, classifySlotAvailability } = require("../lib/bookingRules");

test("booking amount uses the hourly rate and selected duration", () => {
  assert.equal(calculateBookingAmount(42.5, 3), 127.5);
  assert.equal(calculateBookingAmount(10.999, 1), 11);
});

test("final charge uses actual parking duration and rounds to cents", () => {
  assert.equal(calculateFinalCharge(45, 120), 90);
  assert.equal(calculateFinalCharge(0, 100), 1.67);
});

test("only confirmed bookings past end time expire", () => {
  const now = new Date("2026-12-08T10:00:00Z");
  assert.equal(shouldExpireBooking("confirmed", "2026-12-08T09:59:59Z", now), true);
  assert.equal(shouldExpireBooking("checked-in", "2026-12-08T09:59:59Z", now), false);
  assert.equal(shouldExpireBooking("confirmed", "2026-12-08T10:00:01Z", now), false);
});

test("only future confirmed bookings can be cancelled", () => {
  const now = new Date("2026-12-08T10:00:00Z");
  assert.equal(canCancelBooking("confirmed", "2026-12-08T10:01:00Z", now), true);
  assert.equal(canCancelBooking("checked-in", "2026-12-08T10:01:00Z", now), false);
  assert.equal(canCancelBooking("confirmed", "2026-12-08T09:59:00Z", now), false);
});

test("all-space availability marks only slots without a conflict bookable", () => {
  assert.equal(classifySlotAvailability("maintenance", false, false), "maintenance");
  assert.equal(classifySlotAvailability("available", true, false), "occupied");
  assert.equal(classifySlotAvailability("available", false, true), "booked");
  assert.equal(classifySlotAvailability("available", false, false), "available");
});

test("saved vehicle registration normalizes and invalid types fail schema validation", () => {
  const user = new User({ name: "Test", email: "test@example.test", password: "hash", vehicles: [{ registrationNumber: "ab12cd3456", type: "Car" }] });
  assert.equal(user.vehicles[0].registrationNumber, "AB12CD3456");
  assert.equal(user.validateSync(), undefined);
  const invalid = new User({ name: "Test", email: "invalid@example.test", password: "hash", vehicles: [{ registrationNumber: "X1", type: "Truck" }] });
  assert.ok(invalid.validateSync());
});

test("admin authorization rejects missing and user roles", () => {
  for (const user of [undefined, { role: "user" }]) {
    let status, body, called = false;
    const res = { status(code) { status = code; return this; }, json(value) { body = value; return this; } };
    adminOnly({ user }, res, () => { called = true; });
    assert.equal(status, 403);
    assert.equal(body.message, "Admin access required.");
    assert.equal(called, false);
  }
  let nextCalled = false;
  adminOnly({ user: { role: "admin" } }, {}, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test("admin routes apply authentication and role authorization before endpoints", () => {
  assert.equal(adminRouter.stack[0].name, "protect");
  assert.equal(adminRouter.stack[1].name, "adminOnly");
});

test("public visitors land on Home while saved sessions open the correct dashboard", () => {
  assert.equal(getEntryView("", null), "landing");
  assert.equal(getEntryView("user-token", { role: "user" }), "dashboard");
  assert.equal(getEntryView("admin-token", { role: "admin" }), "admin");
});

test("expired is a valid booking state", () => {
  const booking = new Booking({ user: "507f1f77bcf86cd799439011", slot: "507f1f77bcf86cd799439012", startTime: new Date(), endTime: new Date(Date.now() + 3600000), hours: 1, totalAmount: 10, vehicleNumber: "X1", status: "expired" });
  assert.equal(booking.validateSync(), undefined);
});
