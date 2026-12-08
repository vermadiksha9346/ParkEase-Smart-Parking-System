function getEntryView(token, user) {
  if (!token) return "landing";
  return user?.role === "admin" ? "admin" : "dashboard";
}

module.exports = { getEntryView };
