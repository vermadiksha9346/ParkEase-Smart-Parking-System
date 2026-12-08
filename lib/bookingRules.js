function calculateBookingAmount(pricePerHour, hours) {
  return Math.round(Number(pricePerHour) * Number(hours) * 100) / 100;
}

function calculateFinalCharge(durationMinutes, pricePerHour) {
  const minutes = Math.max(1, Math.ceil(Number(durationMinutes) || 0));
  return Math.round(minutes * Number(pricePerHour) / 60 * 100) / 100;
}

function shouldExpireBooking(status, endTime, now = new Date()) {
  return status === "confirmed" && new Date(endTime) <= now;
}

function canCancelBooking(status, startTime, now = new Date()) {
  return status === "confirmed" && new Date(startTime) > now;
}

function classifySlotAvailability(status, occupied, hasTimeConflict) {
  if (status !== "available") return "maintenance";
  if (occupied) return "occupied";
  if (hasTimeConflict) return "booked";
  return "available";
}

module.exports = { calculateBookingAmount, calculateFinalCharge, shouldExpireBooking, canCancelBooking, classifySlotAvailability };
