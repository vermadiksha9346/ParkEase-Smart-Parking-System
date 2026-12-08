const API = "https://parkease-backend-h471.onrender.com/api";
let token = localStorage.getItem("parkeaseToken") || "";
let currentUser = JSON.parse(localStorage.getItem("parkeaseUser") || "null");
let selectedSlot = null;
let allSlots = [];
let adminSlots = [];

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
    button.disabled = true;
    button.textContent = label;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) button.textContent = button.dataset.originalText;
    delete button.dataset.originalText;
  }
}
function showAuth(mode = "login") {
  authScreen.classList.remove("hidden"); appScreen.classList.add("hidden");
  $("loginForm").classList.toggle("hidden", mode !== "login");
  $("registerForm").classList.toggle("hidden", mode !== "register");
  document.querySelectorAll(".auth-tab").forEach(b => b.classList.toggle("active", b.dataset.auth === mode));
}
function showApp() {
  authScreen.classList.add("hidden"); appScreen.classList.remove("hidden");
  $("userName").textContent = currentUser?.name?.split(" ")[0] || "there";
  document.querySelector(".admin-nav").classList.toggle("hidden", currentUser?.role !== "admin");
  setDefaultDateTime(); loadLocations(); showView("find");
}
async function resumeSession() {
  if (!token) return showAuth("login");
  try {
    const data = await api("/auth/me");
    currentUser = data.user;
    localStorage.setItem("parkeaseUser", JSON.stringify(currentUser));
    showApp();
  } catch (error) {
    token = ""; currentUser = null;
    localStorage.removeItem("parkeaseToken"); localStorage.removeItem("parkeaseUser");
    showAuth("login");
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
  try {
    const start = selectedStart(), end = selectedEnd();
    const params = new URLSearchParams({
      location: $("locationFilter").value, vehicleType: $("vehicleFilter").value,
      startTime: start.toISOString(), endTime: end.toISOString()
    });
    const data = await api("/slots?" + params.toString());
    allSlots = data.slots;
    $("availableCount").textContent = allSlots.length;
    $("resultCount").textContent = `${allSlots.length} space${allSlots.length === 1 ? "" : "s"} found`;
    $("resultsMessage").textContent = `Spaces available for ${$("parkingDate").value} at ${$("parkingTime").value} for ${$("duration").value} hour(s).`;
    renderSlots();
  } catch (e) {
    allSlots = [];
    $("availableCount").textContent = "0";
    $("resultCount").textContent = "Spaces unavailable";
    $("slotsGrid").innerHTML = '<div class="empty-state"><b>Could not load parking spaces.</b>Please check your connection and try again.</div>';
    toast(e.message, true);
  } finally { setLoading(searchButton, false); }
}
function renderSlots() {
  const grid = $("slotsGrid");
  if (!allSlots.length) {
    grid.innerHTML = `<div class="empty-state"><b>No spaces match those details.</b>Try another location, vehicle type or time.</div>`; return;
  }
  grid.innerHTML = allSlots.map(slot => `
    <article class="slot-card">
      <div class="slot-top"><span class="slot-code">${escapeHtml(slot.slotNumber)}</span><span class="available-pill">● Available</span></div>
      <div class="slot-location">${escapeHtml(slot.location)}</div><div class="slot-address">${escapeHtml(slot.address || "Convenient parking location")}</div>
      <div class="slot-tags"><span class="tag">${escapeHtml(slot.vehicleType)}</span>${(slot.features || []).slice(0,2).map(f => `<span class="tag">${escapeHtml(f)}</span>`).join("")}</div>
      <div class="slot-bottom"><div class="price">₹${slot.pricePerHour}<small> / hour</small></div><button class="btn primary" data-book="${slot._id}">Select space →</button></div>
    </article>`).join("");
  grid.querySelectorAll("[data-book]").forEach(btn => btn.addEventListener("click", () => openBooking(btn.dataset.book)));
}
function showView(view) {
  if (view === "admin" && currentUser?.role !== "admin") {
    toast("Admin access required.", true);
    view = "find";
  }
  ["find","bookings","admin"].forEach(v => $(`${v}View`).classList.toggle("hidden", v !== view));
  document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  if (view === "find") loadSlots();
  if (view === "bookings") loadBookings();
  if (view === "admin" && currentUser?.role === "admin") loadAdmin();
}
function openBooking(id) {
  selectedSlot = allSlots.find(s => s._id === id);
  if (!selectedSlot) return;
  const hours = Number($("duration").value);
  $("modalSlotDetails").innerHTML = `<b>${escapeHtml(selectedSlot.slotNumber)} · ${escapeHtml(selectedSlot.location)}</b><br>${escapeHtml(selectedSlot.vehicleType)} · ${$("parkingDate").value} at ${$("parkingTime").value}<br>${hours} hour(s) · ₹${selectedSlot.pricePerHour}/hour`;
  $("bookingTotal").textContent = `₹${selectedSlot.pricePerHour * hours}`;
  $("bookingModal").classList.remove("hidden");
}
function closeBooking() { $("bookingModal").classList.add("hidden"); selectedSlot = null; }
async function loadBookings() {
  try {
    const data = await api("/bookings/mine");
    if (!data.bookings.length) { $("bookingsList").innerHTML = '<div class="empty-state"><b>No bookings yet.</b>Your confirmed parking reservations will appear here.</div>'; return; }
    $("bookingsList").innerHTML = data.bookings.map(b => {
      const slot = b.slotSnapshot || {};
      const start = new Date(b.startTime), end = new Date(b.endTime);
      return `<article class="booking-row"><div><h3>${escapeHtml(slot.slotNumber || b.slot?.slotNumber || "Parking slot")} · ${escapeHtml(slot.location || b.slot?.location || "")}</h3><p>Booking ID: ${escapeHtml(b._id)} · Booked ${new Date(b.createdAt).toLocaleDateString()}<br>${escapeHtml(slot.vehicleType || b.slot?.vehicleType || "Vehicle")} · ${start.toLocaleString()} – ${end.toLocaleString()}<br>Vehicle: ${escapeHtml(b.vehicleNumber)} · ${b.hours} hour(s)</p></div><div class="booking-right"><b>₹${b.totalAmount}</b><span class="status ${b.status}">${b.status.toUpperCase()}</span>${b.status === "confirmed" && start > new Date() ? `<div><button class="cancel-btn" data-cancel="${b._id}">Cancel booking</button></div>` : ""}</div></article>`;
    }).join("");
    document.querySelectorAll("[data-cancel]").forEach(btn => btn.addEventListener("click", async () => {
      if (!confirm("Cancel this booking?")) return;
      try { await api(`/bookings/${btn.dataset.cancel}/cancel`, { method:"PATCH" }); toast("Booking cancelled."); loadBookings(); }
      catch(e) { toast(e.message, true); }
    }));
  } catch (e) { toast(e.message, true); }
}
async function loadAdmin() {
  try {
    const [stats, slots, bookings, users] = await Promise.all([
      api("/admin/stats"), api("/admin/slots"), api("/admin/bookings"), api("/admin/users")
    ]);
    $("adminStats").innerHTML = [
      ["Registered users",stats.totalUsers],["Total parking slots",stats.totalSlots],
      ["Available slots",stats.availableSlots],["Occupied slots",stats.occupiedSlots],
      ["Active bookings",stats.activeBookings],["Completed bookings",stats.completedBookings],
      ["Cancelled bookings",stats.cancelledBookings],["Total revenue",`₹${stats.revenue}`]
    ].map(([label,value]) => `<div class="stat-card"><span>${label}</span><b>${value}</b></div>`).join("");
    adminSlots = slots.slots;
    renderAdminSlots();
    renderAdminBookings(bookings.bookings);
    renderAdminUsers(users.users);
  } catch(e) { toast(e.message, true); }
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
      <div class="admin-record-actions"><select data-status-value aria-label="Booking status">${["confirmed","completed","cancelled"].map(status => `<option value="${status}" ${booking.status === status ? "selected" : ""}>${status}</option>`).join("")}</select><button class="admin-update" data-update-booking="${booking._id}">Update</button></div>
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
document.querySelectorAll("[data-auth]").forEach(b => b.addEventListener("click", () => showAuth(b.dataset.auth)));
document.querySelectorAll("[data-switch]").forEach(b => b.addEventListener("click", () => showAuth(b.dataset.switch)));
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
  token = ""; currentUser = null; localStorage.removeItem("parkeaseToken"); localStorage.removeItem("parkeaseUser"); showAuth("login");
});
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));
$("homeLink").addEventListener("click", e => { e.preventDefault(); showView("find"); });
$("searchBtn").addEventListener("click", loadSlots);
["locationFilter","vehicleFilter","parkingDate","parkingTime","duration"].forEach(id => $(id).addEventListener("change", () => {
  if (id === "parkingDate" || id === "parkingTime") {
    const start = selectedStart();
    if (start <= new Date()) { toast("Choose a future parking start time.", true); return; }
  }
  loadSlots();
}));
$("closeModal").addEventListener("click", closeBooking);
$("bookingModal").addEventListener("click", e => { if (e.target.dataset.close) closeBooking(); });
$("bookingForm").addEventListener("submit", async e => {
  e.preventDefault(); if (!selectedSlot) return;
  const button = e.submitter;
  setLoading(button, true, "Confirming…");
  const body = {
    slotId: selectedSlot._id, startTime: selectedStart().toISOString(),
    hours: Number($("duration").value),
    vehicleNumber: new FormData(e.target).get("vehicleNumber")
  };
  try {
    await api("/bookings",{method:"POST",body:JSON.stringify(body)});
    closeBooking(); toast("Your parking space is confirmed!"); showView("bookings");
  } catch(err) { toast(err.message,true); }
  finally { setLoading(button, false); }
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
  const button = event.target.closest("[data-update-booking]");
  if (!button) return;
  const row = button.closest("[data-booking-row]");
  try {
    await api(`/admin/bookings/${button.dataset.updateBooking}/status`, {
      method:"PATCH", body:JSON.stringify({ status:row.querySelector("[data-status-value]").value })
    });
    toast("Booking status updated."); await loadAdminBookings();
  } catch(error) { toast(error.message, true); }
});
$("adminBookingSearch").addEventListener("input", loadAdminBookings);
$("adminBookingStatus").addEventListener("change", loadAdminBookings);
$("adminUserSearch").addEventListener("input", loadAdminUsers);

resumeSession();
