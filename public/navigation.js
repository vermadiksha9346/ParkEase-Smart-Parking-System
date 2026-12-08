(function (root, factory) {
  const navigation = factory();
  if (typeof module === "object" && module.exports) module.exports = navigation;
  else root.ParkEaseNavigation = navigation;
})(typeof globalThis === "object" ? globalThis : this, function () {
  function getEntryView(token, user) {
    if (!token) return "landing";
    return user && user.role === "admin" ? "admin" : "dashboard";
  }
  return { getEntryView };
});
