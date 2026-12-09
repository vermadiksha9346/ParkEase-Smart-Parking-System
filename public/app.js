const { getEntryView } = window.ParkEaseNavigation;
const API = ["localhost", "127.0.0.1"].includes(window.location.hostname)
  ? "/api"
  : "https://parkease-backend-h471.onrender.com/api";
let token = localStorage.getItem("parkeaseToken") || "";
function readStoredUser() {
  try { return JSON.parse(localStorage.getItem("parkeaseUser") || "null"); }
  catch (_) { localStorage.removeItem("parkeaseUser"); return null; }
}
let currentUser = readStoredUser();
let selectedSlot = null;
let allSlots = [];
let adminSlots = [];
let favoriteLocations = [];
let userBookings = [];
let editingVehicleId = null;

const $ = id => document.getElementById(id);
const authScreen = $("authScreen"), appScreen = $("appScreen");

function toast(message, error = false) {
  const el = $("toast"); el.textContent = message; el.className = `toast show${error ? " error" : ""}`;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.className = "toast", 3200);
}
async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(API + path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Something went wrong.");
  return data;
}
function setLoading(button, loading, label) {
  if (!button) return;
  if (loading) {
    button.dataset.originalText = button.textContent;
    button.dataset.loading = "true";
    button.disabled = true;
    button.textContent = label;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) button.textContent = button.dataset.originalText;
    delete button.dataset.originalText;
    delete button.dataset.loading;
  }
}
function showAuth(mode = "login") {
  $("landingScreen").classList.add("hidden"); authScreen.classList.remove("hidden"); appScreen.classList.add("hidden");
  $("loginForm").classList.toggle("hidden", mode !== "login");
  $("registerForm").classList.toggle("hidden", mode !== "register");
  document.querySelectorAll(".auth-tab").forEach(b => b.classList.toggle("active", b.dataset.auth === mode));
}
function showLanding() {
  $("landingScreen").classList.remove("hidden"); authScreen.classList.add("hidden"); appScreen.classList.add("hidden");
  const signedIn = Boolean(token && currentUser);
  $("landingVisitorActions").classList.toggle("hidden", signedIn);
  $("landingUserActions").classList.toggle("hidden", !signedIn);
  $("landingDashboard").textContent = currentUser?.role === "admin" ? "Admin Dashboard" : "Dashboard";
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function showPublicParking() {
  if (token && currentUser) { showApp(); return showView("find"); }
  currentUser = null;
  authScreen.classList.add("hidden"); $("landingScreen").classList.add("hidden"); appScreen.classList.remove("hidden");
  $("visitorTopbar").classList.remove("hidden"); $("userTopbar").classList.add("hidden");
  showView("find"); loadLocations();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function showApp(defaultView = getEntryView(token, currentUser)) {
  $("landingScreen").classList.add("hidden"); authScreen.classList.add("hidden"); appScreen.classList.remove("hidden");
  $("visitorTopbar").classList.add("hidden"); $("userTopbar").classList.remove("hidden");
  $("userName").textContent = currentUser?.name?.split(" ")[0] || "there";
  favoriteLocations = currentUser?.favoriteLocations || [];
  renderFavorites();
  document.querySelector(".admin-nav").classList.toggle("hidden", currentUser?.role !== "admin");
  setDefaultDateTime(); loadLocations(); refreshAccount(); showView(defaultView);
}
async function refreshAccount() {
  try {
    currentUser = (await api("/auth/me")).user;
    favoriteLocations = currentUser.favoriteLocations || [];
    localStorage.setItem("parkeaseUser", JSON.stringify(currentUser));
    renderFavorites(); renderVehicles();
    if (!$("profileView").classList.contains("hidden")) fillProfile();
  } catch (error) { toast(error.message, true); }
}
async function resumeSession() {
  if (getEntryView(token, currentUser) === "landing") return showLanding();
  try {
    const data = await api("/auth/me");
    currentUser = data.user;
    localStorage.setItem("parkeaseUser", JSON.stringify(currentUser));
    showApp();
  } catch (error) {
    token = ""; currentUser = null;
    localStorage.removeItem("parkeaseToken"); localStorage.removeItem("parkeaseUser");
    showLanding();
  }
}
function setDefaultDateTime() {
  const now = new Date(), date = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  $("parkingDate").min = date.toISOString().slice(0,10);
  $("parkingDate").value = date.toISOString().slice(0,10);
  const future = new Date(now.getTime() + 60 * 60 * 1000);
  $("parkingTime").value = `${String(future.getHours()).padStart(2,"0")}:${String(future.getMinutes()).padStart(2,"0")}`;
}
function selectedStart() {
  return new Date(`${$("parkingDate").value}T${$("parkingTime").value}`);
}
function selectedEnd() {
  return new Date(selectedStart().getTime() + Number($("duration").value) * 3600000);
}
async function loadLocations() {
  try {
    const data = await api("/slots/locations");
    const select = $("locationFilter"), previous = select.value;
    select.innerHTML = '<option value="all">All locations</option>' + data.locations.map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join("");
    if ([...select.options].some(o => o.value === previous)) select.value = previous;
    await loadSlots();
  } catch (e) { toast(e.message, true); }
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
async function loadSlots() {
  const searchButton = $("searchBtn");
  setLoading(searchButton, true, "Searching…");
  if (!allSlots.length) $("slotsGrid").innerHTML = Array.from({ length: 3 }, () => '<div class="slot-skeleton"><i></i><i></i><i></i></div>').join("");
  try {
    const start = selectedStart(), end = selectedEnd();
    if (Number.isNaN(start.getTime()) || start <= new Date()) { toast("Choose a future parking date and start time.", true); return; }
    const params = new URLSearchParams({
      location: $("locationFilter").value, vehicleType: $("vehicleFilter").value,
      startTime: start.toISOString(), endTime: end.toISOString(), search: $("slotSearch").value.trim(), maxPrice: $("maxPrice").value,
      availability: $("availabilityFilter").value
    });
    const data = await api("/slots?" + params.toString());
    allSlots = data.slots;
    $("availableCount").textContent = allSlots.filter(slot => (slot.availability || "available") === "available").length;
    $("resultCount").textContent = `${allSlots.length} space${allSlots.length === 1 ? "" : "s"} found`;
    const timeLabel = `${$("parkingDate").value} at ${$("parkingTime").value} for ${$("duration").value} hour(s)`;
    $("resultsMessage").textContent = $("availabilityFilter").value === "all"
      ? `All matching spaces for ${timeLabel}; ${$("availableCount").textContent} can be booked.`
      : `Available spaces for ${timeLabel}.`;
    renderSlots();
  } catch (e) {
    allSlots = [];
    $("availableCount").textContent = "0";
    $("resultCount").textContent = "Spaces unavailable";
    $("slotsGrid").innerHTML = '<div class="empty-state"><b>Could not load parking spaces.</b>Please check your connection and try again.</div>';
    toast(e.message, true);
  } finally { setLoading(searchButton, false); }
}
function animateCounters(root) {
  root.querySelectorAll(".stat-card b").forEach(element => {
    const original = element.textContent.trim();
    if (!/\d/.test(original)) return;
    const match = original.match(/^([^\d-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/);
    if (!match) return;
    const target = Number(match[2].replace(/,/g, ""));
    if (!Number.isFinite(target)) return;
    const precision = (match[2].split(".")[1] || "").length;
    const start = performance.now(), duration = 520;
    function step(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = `${match[1]}${(target * eased).toLocaleString(undefined, { minimumFractionDigits: precision, maximumFractionDigits: precision })}${match[3]}`;
      if (progress < 1) requestAnimationFrame(step);
      else element.textContent = original;
    }
    requestAnimationFrame(step);
  });
}
function renderSlots() {
  const grid = $("slotsGrid");
  if (!allSlots.length) {
    grid.innerHTML = '<div class="empty-state"><b>No spaces match those details.</b>Try another location, vehicle type or time.</div>';
    return;
  }
  grid.innerHTML = allSlots.map(slot => {
    const availability = slot.availability || "available";
    const label = availability === "booked" ? "Booked for time" : availability[0].toUpperCase() + availability.slice(1);
    const canBook = availability === "available";
    return `<article class="slot-card availability-${availability}">
      <div class="slot-top"><span class="slot-code">${escapeHtml(slot.slotNumber)}</span><span class="availability-pill ${availability}">${escapeHtml(label)}</span><button class="favorite-btn ${favoriteLocations.includes(slot.location) ? "active" : ""}" data-favorite="${escapeHtml(slot.location)}" aria-label="Toggle favorite"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/></svg></button></div>
      <div class="slot-location">${escapeHtml(slot.location)}</div><div class="slot-address">${escapeHtml(slot.address || "Convenient parking location")}</div>
      <div class="slot-tags"><span class="tag">${escapeHtml(slot.vehicleType)}</span>${(slot.features || []).slice(0,2).map(feature => `<span class="tag">${escapeHtml(feature)}</span>`).join("")}</div>
      <div class="slot-bottom"><div class="price">₹${slot.pricePerHour}<small> / hour</small></div>${canBook ? `<button class="btn primary" data-book="${slot._id}">Select space <svg class="icon-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button>` : `<button class="btn outline" disabled>Unavailable</button>`}</div>
    </article>`;
  }).join("");
  grid.querySelectorAll("[data-book]").forEach(button => button.addEventListener("click", () => openBooking(button.dataset.book)));
  grid.querySelectorAll("[data-favorite]").forEach(button => button.addEventListener("click", async () => {
    if (!token) { toast("Log in to save favourite locations.", true); return showAuth("login"); }
    try {
      const data = await api("/auth/favorites", { method:"PATCH", body:JSON.stringify({ location:button.dataset.favorite }) });
      updateFavorites(data.favoriteLocations); renderSlots();
    } catch (error) { toast(error.message, true); }
  }));
}function renderFavorites() {
  const el = $("favoriteLocations");
  if (!el) return;
  el.innerHTML = favoriteLocations.length ? `<b>Favorite locations:</b> ${favoriteLocations.map(x => `<button class="favorite-chip" data-favorite-filter="${escapeHtml(x)}">${escapeHtml(x)}</button>`).join("")}` : "";
  el.querySelectorAll("[data-favorite-filter]").forEach(btn => btn.addEventListener("click", () => { $("locationFilter").value = btn.dataset.favoriteFilter; loadSlots(); }));
}
function showView(view) {
  let navView = view;
  if (view === "home") return showLanding();
  if (!token && !["find"].includes(view)) {
    toast("Log in to access your dashboard.", true);
    return showAuth("login");
  }
  if (view === "admin" && currentUser?.role !== "admin") {
    toast("Admin access required.", true);
    view = "find";
    navView = "find";
  }
  ["find","dashboard","bookings","vehicles","favorites","profile","admin"].forEach(v => $(`${v}View`).classList.toggle("hidden", v !== view));
  document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.view === (navView === "home" ? "home" : view)));
  if (view === "find") loadSlots();
  if (view === "bookings") loadBookings();
  if (view === "dashboard") loadUserDashboard();
  if (view === "vehicles") renderVehicles();
  if (view === "favorites") renderUserFavorites();
  if (view === "profile") fillProfile();
  if (view === "admin" && currentUser?.role === "admin") loadAdmin();
}
function openBooking(id) {
  if (!token) {
    toast("Log in or register to reserve this parking space.", true);
    return showAuth("login");
  }
  selectedSlot = allSlots.find(s => s._id === id);
  if (!selectedSlot) return;
  const hours = Number($("duration").value);
  $("modalSlotDetails").innerHTML = `<b>${escapeHtml(selectedSlot.slotNumber)} · ${escapeHtml(selectedSlot.location)}</b><br>${escapeHtml(selectedSlot.vehicleType)} · ${$("parkingDate").value} at ${$("parkingTime").value}<br>${hours} hour(s) · ₹${selectedSlot.pricePerHour}/hour`;
  $("bookingTotal").textContent = `₹${selectedSlot.pricePerHour * hours}`;
  renderBookingVehicleOptions();
  $("bookingModal").classList.remove("hidden");
}
function closeBooking() { $("bookingModal").classList.add("hidden"); selectedSlot = null; }
function renderBookingVehicleOptions() {
  const select = $("bookingVehicleSelect");
  const vehicles = (currentUser?.vehicles || []).filter(vehicle => !selectedSlot || vehicle.type === selectedSlot.vehicleType);
  select.innerHTML = '<option value="manual">Enter a vehicle manually</option>' + vehicles.map(vehicle => `<option value="${vehicle._id}">${escapeHtml(vehicle.nickname || vehicle.registrationNumber)} · ${escapeHtml(vehicle.type)}</option>`).join("");
  const manual = select.value === "manual";
  $("manualVehicleField").classList.toggle("hidden", !manual);
  $("bookingForm").elements.namedItem("vehicleNumber").required = manual;
  if (!vehicles.length && currentUser?.vehicles?.length) select.options[0].textContent = `No saved ${selectedSlot?.vehicleType || "matching"} vehicle · enter manually`;
}
async function loadBookings() {
  try {
    const params = new URLSearchParams({ search: $("bookingSearch").value.trim(), status: $("bookingStatusFilter").value });
    const data = await api(`/bookings/mine?${params}`);
    userBookings = data.bookings;
    if (!data.bookings.length) { $("bookingsList").innerHTML = '<div class="empty-state"><b>No bookings yet.</b>Your confirmed parking reservations will appear here.</div>'; return; }
    const renderBooking = b => {
      const slot = b.slotSnapshot || {};
      const start = new Date(b.startTime), end = new Date(b.endTime);
      return `<article class="booking-row"><div><h3>${escapeHtml(slot.slotNumber || b.slot?.slotNumber || "Parking slot")} · ${escapeHtml(slot.location || b.slot?.location || "")}</h3><p>Booking ID: ${escapeHtml(b._id)} · Booked ${new Date(b.createdAt).toLocaleDateString()}<br>${escapeHtml(slot.vehicleType || b.slot?.vehicleType || "Vehicle")} · ${start.toLocaleString()} – ${end.toLocaleString()}<br>Vehicle: ${escapeHtml(b.vehicleNumber)} · ${b.hours} hour(s)${b.checkedInAt ? `<br>Entry ${new Date(b.checkedInAt).toLocaleString()}${b.checkedOutAt ? ` · Exit ${new Date(b.checkedOutAt).toLocaleString()} · ${b.parkingDurationMinutes} min · Charge ₹${b.finalCharge}` : ""}` : ""}<br>${["confirmed","checked-in"].includes(b.status) ? `<span class="countdown" data-countdown-start="${start.toISOString()}" data-countdown-end="${end.toISOString()}" data-status="${b.status}"></span>` : ""}</p>${b.qrCode && b.status !== "cancelled" ? `<img class="booking-qr" src="${b.qrCode}" alt="Booking QR pass" />` : ""}</div><div class="booking-right"><b>₹${b.finalCharge ?? b.totalAmount}</b><span class="status ${b.status}">${b.status.toUpperCase()}</span>${b.status === "confirmed" && start > new Date() ? `<div><button class="cancel-btn" data-cancel="${b._id}">Cancel booking</button></div>` : ""}</div></article>`;
    };
    const upcoming = data.bookings.filter(b => ["confirmed", "checked-in"].includes(b.status));
    const history = data.bookings.filter(b => !["confirmed", "checked-in"].includes(b.status));
    $("bookingsList").innerHTML = `${upcoming.length ? `<h3>Upcoming and active</h3>${upcoming.map(renderBooking).join("")}` : ""}${history.length ? `<h3>Booking history</h3>${history.map(renderBooking).join("")}` : ""}`;
    updateCountdowns();
    document.querySelectorAll("[data-cancel]").forEach(btn => btn.addEventListener("click", async () => {
      if (!confirm("Cancel this booking?")) return;
      try { await api(`/bookings/${btn.dataset.cancel}/cancel`, { method:"PATCH" }); toast("Booking cancelled."); loadBookings(); }
      catch(e) { toast(e.message, true); }
    }));
  } catch (e) { toast(e.message, true); }
}
function updateCountdowns() {
  document.querySelectorAll("[data-countdown-start]").forEach(el => {
    const now = Date.now(), start = new Date(el.dataset.countdownStart).getTime(), end = new Date(el.dataset.countdownEnd).getTime();
    const toStart = el.dataset.status !== "checked-in" && now < start;
    const remaining = (toStart ? start : end) - now;
    if (remaining <= 0) { el.textContent = "Booking time ended"; return; }
    const seconds = Math.floor(remaining / 1000), hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds % 3600 / 60), rest = seconds % 60;
    el.textContent = `${toStart ? "Starts in" : "Ends in"}: ${hours}h ${minutes}m ${rest}s`;
  });
}
setInterval(updateCountdowns, 1000);
async function loadUserDashboard() {
  try {
    const [summary, data] = await Promise.all([api("/bookings/summary"), api("/bookings/mine?status=all")]);
    const stats = [["Total bookings", summary.total], ["Active now", summary.active], ["Upcoming", summary.upcoming], ["Completed", summary.completed], ["Expired", summary.expired], ["Completed charges", `₹${Number(summary.paid).toFixed(2)}`], ["Booked value", `₹${Number(summary.booked).toFixed(2)}`]];
    $("userStats").innerHTML = stats.map(([label, value]) => `<div class="stat-card"><span>${label}</span><b>${value}</b></div>`).join("");
    animateCounters($("userStats"));
    const next = data.bookings.filter(b => ["confirmed", "checked-in"].includes(b.status)).sort((a, b) => new Date(a.startTime) - new Date(b.startTime))[0];
    $("nextBooking").innerHTML = next ? `<article class="booking-row"><div><h3>${escapeHtml(next.slotSnapshot?.slotNumber || "Parking space")} · ${escapeHtml(next.slotSnapshot?.location || "")}</h3><p>${new Date(next.startTime).toLocaleString()} – ${new Date(next.endTime).toLocaleString()} · ${escapeHtml(next.vehicleNumber)}<br><span class="countdown" data-countdown-start="${next.startTime}" data-countdown-end="${next.endTime}" data-status="${next.status}"></span></p>${next.qrCode ? `<img class="booking-qr" src="${next.qrCode}" alt="Digital parking pass QR code">` : ""}</div><div class="booking-right"><b>₹${next.finalCharge ?? next.totalAmount}</b><span class="status ${next.status}">${next.status.toUpperCase()}</span></div></article>` : '<div class="empty-state compact-empty"><b>No upcoming parking.</b>Find a space whenever you need one.</div>';
    $("dashboardProfile").innerHTML = `<div class="account-summary"><b>${escapeHtml(currentUser?.name || "ParkEase member")}</b><span>${escapeHtml(currentUser?.email || "")}</span><span>${escapeHtml(currentUser?.phone || "Phone not added")}</span><span>${(currentUser?.vehicles || []).length} saved vehicle(s)</span></div>`;
    renderUserFavorites(); updateCountdowns();
  } catch (error) { toast(error.message, true); }
}
function fillProfile() {
  if (!currentUser) return;
  const form = $("profileForm");
  form.elements.namedItem("name").value = currentUser.name || "";
  form.elements.namedItem("email").value = currentUser.email || "";
  form.elements.namedItem("phone").value = currentUser.phone || "";
  form.elements.namedItem("role").value = currentUser.role || "user";
}
function renderVehicles() {
  const list = $("vehiclesList"); if (!list) return;
  const vehicles = currentUser?.vehicles || [];
  list.innerHTML = vehicles.length ? vehicles.map(vehicle => `<article class="vehicle-card"><div class="vehicle-icon">${vehicle.type === "Bike" ? "↗" : vehicle.type === "EV" ? "⚡" : "▰"}</div><div class="vehicle-info"><b>${escapeHtml(vehicle.nickname || vehicle.registrationNumber)}</b><span>${escapeHtml(vehicle.registrationNumber)} · ${escapeHtml(vehicle.type)}</span><small>${[vehicle.make, vehicle.model, vehicle.color].filter(Boolean).map(escapeHtml).join(" · ") || "Add make, model or color details"}</small></div><div class="vehicle-actions"><button class="admin-edit" data-vehicle-edit="${vehicle._id}">Edit</button><button class="delete-slot" data-vehicle-delete="${vehicle._id}">Delete</button></div></article>`).join("") : '<div class="empty-state"><b>Your garage is empty.</b>Add a vehicle to select it quickly when you book parking.</div>';
  renderBookingVehicleOptions();
}
function renderUserFavorites() {
  const markup = favoriteLocations.length ? favoriteLocations.map(location => `<article class="favorite-card"><div><span class="eyebrow">FAVOURITE LOCATION</span><b>${escapeHtml(location)}</b></div><button class="btn primary" data-find-favorite="${escapeHtml(location)}">Find parking</button><button class="favorite-remove" data-remove-favorite="${escapeHtml(location)}" aria-label="Remove ${escapeHtml(location)} from favourites">×</button></article>`).join("") : '<div class="empty-state"><b>No favourite locations yet.</b>Save a location from Find Parking to see it here.</div>';
  [$("favoritesList"), $("dashboardFavorites")].filter(Boolean).forEach(el => { el.innerHTML = markup; });
}
async function loadAdmin() {
  try {
    const [stats, slots, bookings, users, vehicles, health] = await Promise.all([
      api(`/admin/stats?period=${encodeURIComponent($("analyticsPeriod").value)}`), api("/admin/slots"), api("/admin/bookings"), api("/admin/users"), api("/admin/vehicles"), api("/health")
    ]);
    $("adminStats").innerHTML = [
      ["Registered users",stats.totalUsers],["Total parking slots",stats.totalSlots],
      ["Available slots",stats.availableSlots],["Occupied slots",stats.occupiedSlots],
      ["Maintenance slots",stats.maintenanceSlots],["Occupancy",`${stats.occupancyPercent}%`],
      ["Active bookings",stats.activeBookings],["Completed bookings",stats.completedBookings],
      ["Upcoming bookings",stats.upcomingBookings],["Cancelled bookings",stats.cancelledBookings],
      ["Expired bookings",stats.expiredBookings],["Total revenue",`₹${stats.revenue}`]
    ].map(([label,value]) => `<div class="stat-card"><span>${label}</span><b>${value}</b></div>`).join("");
    animateCounters($("adminStats"));
    adminSlots = slots.slots;
    renderAdminSlots();
    renderAdminBookings(bookings.bookings);
    renderAdminUsers(users.users);
    renderAdminVehicles(vehicles.vehicles);
    renderAdminHealth(health);
    renderAnalytics(stats.analytics);
    $("occupancyChart").innerHTML = (stats.occupancyByLocation || []).map(item => `<div class="occupancy-row"><span>${escapeHtml(item.location)}</span><div><i style="width:${item.total ? Math.round(item.occupied / item.total * 100) : 0}%"></i></div><small>${item.occupied}/${item.total} occupied</small></div>`).join("") || "No parking locations yet.";
    $("recentBookings").innerHTML = (stats.recentBookings || []).map(b => `<div class="admin-record-row"><b>${escapeHtml(b.slotSnapshot?.slotNumber || "Slot")} · ${escapeHtml(b.slotSnapshot?.location || "")}</b><span>${escapeHtml(b.vehicleNumber)} · ${escapeHtml(b.status)} · ₹${b.totalAmount}</span></div>`).join("");
  } catch(e) { toast(e.message, true); }
}
function renderAnalytics(analytics) {
  const points = analytics?.points || [];
  const chart = $("analyticsChart");
  const period = analytics?.period || "week";
  $("analyticsTitle").textContent = `${period[0].toUpperCase()}${period.slice(1)}ly booking and revenue trends`;
  if (!points.length) { chart.innerHTML = '<div class="admin-empty">No bookings in this period yet.</div>'; return; }
  const maxBookings = Math.max(1, ...points.map(point => point.bookings));
  const maxRevenue = Math.max(1, ...points.map(point => point.revenue));
  chart.innerHTML = points.map(point => {
    const date = new Date(point._id);
    const label = period === "day" ? date.toLocaleTimeString([], { hour: "numeric" }) : date.toLocaleDateString([], { month: "short", day: period === "month" ? undefined : "numeric" });
    return `<div class="analytics-row"><span>${escapeHtml(label)}</span><div class="analytics-bars"><div class="analytics-bar bookings-bar" style="--bar:${Math.max(2, point.bookings / maxBookings * 100)}%" title="${point.bookings} bookings"></div><div class="analytics-bar revenue-bar" style="--bar:${Math.max(2, point.revenue / maxRevenue * 100)}%" title="₹${point.revenue} revenue"></div></div><small>${point.bookings} · ₹${Number(point.revenue).toFixed(0)}</small></div>`;
  }).join("");
}
function renderAdminSlots() {
  const list = $("adminSlotList");
  if (!adminSlots.length) { list.innerHTML = '<div class="admin-empty">No parking slots have been added.</div>'; return; }
  list.innerHTML = adminSlots.map(slot => `<div class="admin-slot">
    <div class="admin-slot-info"><b>${escapeHtml(slot.slotNumber)}</b> · ${escapeHtml(slot.location)}<small>${escapeHtml(slot.vehicleType)} · ₹${slot.pricePerHour}/hr · ${escapeHtml(slot.status)}${slot.liveStatus?.occupied ? " · Occupied" : ""}</small></div>
    <div class="admin-slot-actions"><button class="admin-edit" data-edit="${slot._id}">Edit</button><button class="delete-slot" data-delete="${slot._id}">Delete</button></div>
  </div>`).join("");
}
function renderAdminBookings(bookings) {
  const list = $("adminBookings");
  if (!bookings.length) { list.innerHTML = '<div class="admin-empty">No bookings match these filters.</div>'; return; }
  list.innerHTML = bookings.map(booking => {
    const snapshot = booking.slotSnapshot || {};
    return `<div class="admin-record-row" data-booking-row="${booking._id}">
      <div><b>${escapeHtml(snapshot.slotNumber || booking.slot?.slotNumber || "Parking slot")} · ${escapeHtml(snapshot.location || booking.slot?.location || "")}</b>
        <p>${escapeHtml(booking.user?.name || "User")} (${escapeHtml(booking.user?.email || "")}) · ${escapeHtml(snapshot.vehicleType || booking.slot?.vehicleType || "")} · ${escapeHtml(booking.vehicleNumber)}<br>ID ${escapeHtml(booking._id)} · ${new Date(booking.startTime).toLocaleString()} – ${new Date(booking.endTime).toLocaleString()} · ₹${booking.totalAmount}</p></div>
      <div class="admin-record-actions"><span class="status ${booking.status}">${escapeHtml(booking.status)}</span>${booking.status === "confirmed" && new Date(booking.startTime) > new Date() ? `<button class="admin-update" data-cancel-admin-booking="${booking._id}">Cancel</button>` : ""}</div>
    </div>`;
  }).join("");
}
function renderAdminUsers(users) {
  const list = $("adminUsers");
  if (!users.length) { list.innerHTML = '<div class="admin-empty">No users match this search.</div>'; return; }
  list.innerHTML = users.map(user => `<div class="admin-record-row"><div><b>${escapeHtml(user.name)}</b><p>${escapeHtml(user.email)}${user.phone ? ` · ${escapeHtml(user.phone)}` : ""}</p></div><span class="status">${escapeHtml(user.role)}</span></div>`).join("");
}
async function loadAdminBookings() {
  const params = new URLSearchParams({ search: $("adminBookingSearch").value.trim(), status: $("adminBookingStatus").value });
  try { renderAdminBookings((await api(`/admin/bookings?${params}`)).bookings); }
  catch(error) { toast(error.message, true); }
}
async function loadAdminUsers() {
  const params = new URLSearchParams({ search: $("adminUserSearch").value.trim() });
  try { renderAdminUsers((await api(`/admin/users?${params}`)).users); }
  catch(error) { toast(error.message, true); }
}
function renderAdminVehicles(vehicles) {
  const list = $("adminVehicles");
  const search = $("adminVehicleSearch").value.trim().toLowerCase();
  const matches = vehicles.filter(vehicle => !search || [vehicle.registrationNumber, vehicle.type, vehicle.make, vehicle.model, vehicle.color, vehicle.nickname, vehicle.ownerName, vehicle.ownerEmail].some(value => String(value || "").toLowerCase().includes(search)));
  list.innerHTML = matches.length ? matches.map(vehicle => `<div class="admin-record-row"><div><b>${escapeHtml(vehicle.registrationNumber)} · ${escapeHtml(vehicle.type)}</b><p>${escapeHtml([vehicle.nickname, vehicle.make, vehicle.model, vehicle.color].filter(Boolean).join(" · ") || "No additional vehicle details")}</p></div><span>${escapeHtml(vehicle.ownerName)} · ${escapeHtml(vehicle.ownerEmail)}</span></div>`).join("") : '<div class="admin-empty">No registered vehicles match this search.</div>';
}
function renderAdminHealth(health) {
  $("adminSystemStatus").innerHTML = `<span class="health-indicator ${health.success ? "healthy" : "unhealthy"}"></span><b>Backend:</b> ${health.success ? "Online" : "Unavailable"}<br><span class="health-indicator ${health.database === "connected" ? "healthy" : "unhealthy"}"></span><b>MongoDB:</b> ${escapeHtml(health.database)} · role checked for this admin session`;
}
async function loadAdminVehicles() {
  const params = new URLSearchParams({ search: $("adminVehicleSearch").value.trim() });
  try { renderAdminVehicles((await api(`/admin/vehicles?${params}`)).vehicles); }
  catch (error) { toast(error.message, true); }
}
document.querySelectorAll("[data-auth]").forEach(b => b.addEventListener("click", () => showAuth(b.dataset.auth)));
document.querySelectorAll("[data-switch]").forEach(b => b.addEventListener("click", () => showAuth(b.dataset.switch)));
document.querySelectorAll("[data-return-home]").forEach(b => b.addEventListener("click", showLanding));
document.querySelectorAll("[data-public-view]").forEach(b => b.addEventListener("click", () => {
  if (b.dataset.publicView === "home") showLanding(); else showPublicParking();
}));
$("landingHome").addEventListener("click", event => { event.preventDefault(); showLanding(); });
$("landingDashboard").addEventListener("click", () => { showApp(); showView(currentUser?.role === "admin" ? "admin" : "dashboard"); });
$("landingLogout").addEventListener("click", () => $("logoutBtn").click());
$("landingSignIn").addEventListener("click", () => showAuth("login"));
$("landingRegister").addEventListener("click", () => showAuth("register"));
$("heroFindParking").addEventListener("click", showPublicParking);
$("heroCreateAccount").addEventListener("click", () => showAuth("register"));
$("landingBottomCta").addEventListener("click", () => showAuth("register"));
$("loginFormEl").addEventListener("submit", async e => {
  e.preventDefault(); const body = Object.fromEntries(new FormData(e.target)), button = e.submitter;
  setLoading(button, true, "Signing in…");
  try { const data = await api("/auth/login",{method:"POST",body:JSON.stringify(body)}); saveSession(data); toast("Welcome back!"); }
  catch(err) { toast(err.message,true); }
  finally { setLoading(button, false); }
});
$("registerFormEl").addEventListener("submit", async e => {
  e.preventDefault(); const body = Object.fromEntries(new FormData(e.target)), button = e.submitter;
  setLoading(button, true, "Creating account…");
  try { const data = await api("/auth/register",{method:"POST",body:JSON.stringify(body)}); saveSession(data); toast("Account created. Welcome to ParkEase!"); }
  catch(err) { toast(err.message,true); }
  finally { setLoading(button, false); }
});
function saveSession(data) {
  token = data.token; currentUser = data.user;
  localStorage.setItem("parkeaseToken",token); localStorage.setItem("parkeaseUser",JSON.stringify(currentUser));
  showApp();
}
 $("logoutBtn").addEventListener("click", async () => {
  try { await api("/auth/logout", { method:"POST" }); }
  catch(error) { toast(error.message, true); }
  token = ""; currentUser = null; localStorage.removeItem("parkeaseToken"); localStorage.removeItem("parkeaseUser"); showLanding();
});
document.addEventListener("click", event => { const item = event.target.closest("[data-view]"); if (item) showView(item.dataset.view); });
document.addEventListener("click", event => {
  const item = event.target.closest("[data-admin-target]");
  if (!item) return;
  if (currentUser?.role !== "admin") return toast("Admin access required.", true);
  document.getElementById(item.dataset.adminTarget)?.scrollIntoView({ behavior: "smooth", block: "start" });
});
$("homeLink").addEventListener("click", e => { e.preventDefault(); showLanding(); });
$("visitorBrand").addEventListener("click", event => { event.preventDefault(); showLanding(); });
$("visitorHome").addEventListener("click", showLanding);
$("visitorFind").addEventListener("click", () => showPublicParking());
$("visitorLogin").addEventListener("click", () => showAuth("login"));
$("visitorRegister").addEventListener("click", () => showAuth("register"));
$("searchBtn").addEventListener("click", loadSlots);
let bookingSearchDebounce;
$("bookingSearch").addEventListener("input", () => { clearTimeout(bookingSearchDebounce); bookingSearchDebounce = setTimeout(loadBookings, 250); });
$("bookingStatusFilter").addEventListener("change", loadBookings);
$("bookingVehicleSelect").addEventListener("change", () => {
  const manual = $("bookingVehicleSelect").value === "manual";
  $("manualVehicleField").classList.toggle("hidden", !manual);
  $("bookingForm").elements.namedItem("vehicleNumber").required = manual;
});
["locationFilter","vehicleFilter","parkingDate","parkingTime","duration","maxPrice","availabilityFilter"].forEach(id => $(id).addEventListener("change", () => {
  if (id === "parkingDate" || id === "parkingTime") {
    const start = selectedStart();
    if (start <= new Date()) { toast("Choose a future parking start time.", true); return; }
  }
  loadSlots();
}));
let searchDebounce;
$("slotSearch").addEventListener("input", () => { clearTimeout(searchDebounce); searchDebounce = setTimeout(loadSlots, 300); });
setInterval(() => {
  if (!appScreen.classList.contains("hidden") && !$("findView").classList.contains("hidden")) loadSlots();
}, 20000);
$("closeModal").addEventListener("click", closeBooking);
$("bookingModal").addEventListener("click", e => { if (e.target.dataset.close) closeBooking(); });
$("bookingForm").addEventListener("submit", async e => {
  e.preventDefault(); if (!selectedSlot) return;
  const button = e.submitter;
  setLoading(button, true, "Confirming…");
  const body = {
    slotId: selectedSlot._id, startTime: selectedStart().toISOString(),
    hours: Number($("duration").value),
    vehicleNumber: $("bookingVehicleSelect").value === "manual" ? new FormData(e.target).get("vehicleNumber") : undefined,
    vehicleId: $("bookingVehicleSelect").value === "manual" ? undefined : $("bookingVehicleSelect").value
  };
  try {
    await api("/bookings",{method:"POST",body:JSON.stringify(body)});
    closeBooking(); toast("Your parking space is confirmed!"); showView("bookings"); loadUserDashboard();
  } catch(err) { toast(err.message,true); }
  finally { setLoading(button, false); }
});
$("profileForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget, button = event.submitter;
  const body = { name: form.elements.namedItem("name").value, phone: form.elements.namedItem("phone").value };
  setLoading(button, true, "Saving…");
  try {
    currentUser = (await api("/auth/profile", { method: "PATCH", body: JSON.stringify(body) })).user;
    localStorage.setItem("parkeaseUser", JSON.stringify(currentUser));
    $("userName").textContent = currentUser.name.split(" ")[0];
    fillProfile(); toast("Profile updated.");
  } catch (error) { toast(error.message, true); }
  finally { setLoading(button, false); }
});
function resetVehicleForm() {
  editingVehicleId = null; $("vehicleForm").reset();
  $("vehicleFormTitle").textContent = "Add a vehicle";
  $("vehicleForm").querySelector('[type="submit"]').textContent = "Save vehicle";
  $("cancelVehicleEdit").classList.add("hidden");
}
$("vehicleForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget, button = event.submitter;
  const body = Object.fromEntries(new FormData(form));
  setLoading(button, true, "Saving…");
  try {
    const path = editingVehicleId ? `/auth/vehicles/${editingVehicleId}` : "/auth/vehicles";
    const result = await api(path, { method: editingVehicleId ? "PATCH" : "POST", body: JSON.stringify(body) });
    currentUser.vehicles = result.vehicles; localStorage.setItem("parkeaseUser", JSON.stringify(currentUser));
    setLoading(button, false);
    resetVehicleForm(); renderVehicles(); toast("Vehicle saved.");
  } catch (error) { toast(error.message, true); }
  finally { setLoading(button, false); }
});
$("cancelVehicleEdit").addEventListener("click", resetVehicleForm);
$("vehiclesList").addEventListener("click", async event => {
  const edit = event.target.closest("[data-vehicle-edit]");
  if (edit) {
    const vehicle = currentUser.vehicles.find(item => item._id === edit.dataset.vehicleEdit);
    if (!vehicle) return;
    editingVehicleId = vehicle._id;
    for (const [key, value] of Object.entries(vehicle)) if ($("vehicleForm").elements.namedItem(key)) $("vehicleForm").elements.namedItem(key).value = value || "";
    $("vehicleFormTitle").textContent = "Edit vehicle"; $("vehicleForm").querySelector('[type="submit"]').textContent = "Save changes"; $("cancelVehicleEdit").classList.remove("hidden");
    $("vehicleForm").scrollIntoView({ behavior: "smooth", block: "center" }); return;
  }
  const remove = event.target.closest("[data-vehicle-delete]");
  if (!remove || !confirm("Delete this saved vehicle? Existing bookings will keep their vehicle details.")) return;
  try {
    const result = await api(`/auth/vehicles/${remove.dataset.vehicleDelete}`, { method: "DELETE" });
    currentUser.vehicles = result.vehicles; localStorage.setItem("parkeaseUser", JSON.stringify(currentUser)); renderVehicles(); toast("Saved vehicle deleted.");
  } catch (error) { toast(error.message, true); }
});
function updateFavorites(next) {
  favoriteLocations = next; currentUser.favoriteLocations = next;
  localStorage.setItem("parkeaseUser", JSON.stringify(currentUser));
  renderFavorites(); renderUserFavorites();
}
document.addEventListener("click", async event => {
  const remove = event.target.closest("[data-remove-favorite]");
  if (remove) {
    try { const result = await api("/auth/favorites", { method: "PATCH", body: JSON.stringify({ location: remove.dataset.removeFavorite }) }); updateFavorites(result.favoriteLocations); toast("Favourite removed."); }
    catch (error) { toast(error.message, true); }
    return;
  }
  const find = event.target.closest("[data-find-favorite]");
  if (find) { $("locationFilter").value = find.dataset.findFavorite; showView("find"); }
});
$("addSlotForm").addEventListener("submit", async e => {
  e.preventDefault(); const body = Object.fromEntries(new FormData(e.target)), button = e.submitter;
  body.pricePerHour = Number(body.pricePerHour); body.features = ["CCTV"];
  setLoading(button, true, "Adding…");
  try { await api("/admin/slots",{method:"POST",body:JSON.stringify(body)}); e.target.reset(); toast("New parking slot added."); loadAdmin(); }
  catch(err) { toast(err.message,true); }
  finally { setLoading(button, false); }
});

$("adminSlotList").addEventListener("click", async event => {
  const editButton = event.target.closest("[data-edit]");
  if (editButton) {
    const slot = adminSlots.find(item => item._id === editButton.dataset.edit);
    const row = editButton.closest(".admin-slot");
    if (!slot || row.querySelector(".admin-edit-form")) return;
    row.insertAdjacentHTML("beforeend", `<form class="admin-edit-form" data-edit-form data-slot-id="${slot._id}">
      <input name="slotNumber" aria-label="Slot number" value="${escapeHtml(slot.slotNumber)}" required />
      <input name="location" aria-label="Location" value="${escapeHtml(slot.location)}" required />
      <input name="address" aria-label="Address" value="${escapeHtml(slot.address || "")}" />
      <select name="vehicleType" aria-label="Vehicle type">${["Car","Bike","EV"].map(type => `<option ${type === slot.vehicleType ? "selected" : ""}>${type}</option>`).join("")}</select>
      <input name="pricePerHour" type="number" min="1" aria-label="Price per hour" value="${slot.pricePerHour}" required />
      <select name="status" aria-label="Slot status"><option value="available" ${slot.status === "available" ? "selected" : ""}>Available</option><option value="maintenance" ${slot.status === "maintenance" ? "selected" : ""}>Maintenance</option></select>
      <input name="features" aria-label="Features, comma separated" value="${escapeHtml((slot.features || []).join(", "))}" />
      <div class="admin-edit-actions"><button type="submit" class="btn primary">Save changes</button><button type="button" class="btn-cancel-edit">Cancel</button></div>
    </form>`);
    return;
  }
  const deleteButton = event.target.closest("[data-delete]");
  if (!deleteButton || !confirm("Delete this slot?")) return;
  try {
    await api(`/admin/slots/${deleteButton.dataset.delete}`, { method:"DELETE" });
    toast("Slot deleted."); await loadAdmin();
  } catch(error) { toast(error.message, true); }
});
$("adminSlotList").addEventListener("click", event => {
  if (event.target.closest(".btn-cancel-edit")) event.target.closest(".admin-edit-form").remove();
});
$("adminSlotList").addEventListener("submit", async event => {
  const form = event.target.closest("[data-edit-form]");
  if (!form) return;
  event.preventDefault();
  const body = Object.fromEntries(new FormData(form));
  body.pricePerHour = Number(body.pricePerHour);
  body.features = body.features.split(",").map(feature => feature.trim()).filter(Boolean);
  try {
    await api(`/admin/slots/${form.dataset.slotId}`, { method:"PATCH", body:JSON.stringify(body) });
    toast("Parking slot updated."); await loadAdmin();
  } catch(error) { toast(error.message, true); }
});
$("adminBookings").addEventListener("click", async event => {
  const button = event.target.closest("[data-cancel-admin-booking]");
  if (!button) return;
  if (!confirm("Cancel this upcoming booking?")) return;
  try {
    await api(`/admin/bookings/${button.dataset.cancelAdminBooking}/status`, {
      method:"PATCH", body:JSON.stringify({ status:"cancelled" })
    });
    toast("Booking cancelled and released."); await loadAdmin();
  } catch(error) { toast(error.message, true); }
});
$("adminBookingSearch").addEventListener("input", loadAdminBookings);
$("adminBookingStatus").addEventListener("change", loadAdminBookings);
$("adminUserSearch").addEventListener("input", loadAdminUsers);
$("adminVehicleSearch").addEventListener("input", loadAdminVehicles);
$("refreshAdminHealth").addEventListener("click", async () => {
  try { renderAdminHealth(await api("/health")); toast("Service status refreshed."); }
  catch (error) { toast(error.message, true); }
});
$("analyticsPeriod").addEventListener("change", loadAdmin);
$("downloadReport").addEventListener("click", async event => {
  const button = event.currentTarget;
  setLoading(button, true, "Preparing report…");
  try {
    const response = await fetch(API + "/admin/reports/bookings.csv", { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || "Could not download the report.");
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a"); link.href = url; link.download = "parkease-bookings.csv"; link.click();
    URL.revokeObjectURL(url); toast("Bookings report downloaded.");
  } catch (error) { toast(error.message, true); }
  finally { setLoading(button, false); }
});
$("adminView").addEventListener("click", event => {
  if (event.target.closest("[data-download-report]")) $("downloadReport").click();
});
$("verifyBookingForm").addEventListener("submit", async event => {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.target));
  try {
    const result = await api("/bookings/verify", { method:"POST", body:JSON.stringify(body) });
    $("verifyResult").textContent = `${result.message} ${result.booking.vehicleNumber} · ${result.booking.status}${result.booking.finalCharge !== undefined ? ` · ₹${result.booking.finalCharge}` : ""}`;
    event.target.reset();
    loadAdmin();
  } catch (error) { $("verifyResult").textContent = error.message; }
});
let qrStream;
$("scanQrBtn").addEventListener("click", async () => {
  const video = $("qrVideo");
  if (!window.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) { $("verifyResult").textContent = "QR camera scanning is not supported here. Paste the scanned QR text into the field."; return; }
  try {
    qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    video.srcObject = qrStream; video.classList.remove("hidden"); await video.play();
    const detector = new BarcodeDetector({ formats: ["qr_code"] });
    const scan = async () => {
      if (!qrStream) return;
      try {
        const codes = await detector.detect(video);
        if (codes.length) {
          $("verifyBookingForm").elements.namedItem("qrToken").value = codes[0].rawValue;
          $("verifyResult").textContent = "QR captured. Choose entry or exit and press Verify.";
          qrStream.getTracks().forEach(track => track.stop()); qrStream = null; video.classList.add("hidden"); return;
        }
      } catch (_) { /* Keep scanning while the camera frame becomes readable. */ }
      requestAnimationFrame(scan);
    };
    scan();
  } catch (error) { $("verifyResult").textContent = "Could not open the camera. Check browser camera permission or paste the QR text."; }
});

resumeSession();
