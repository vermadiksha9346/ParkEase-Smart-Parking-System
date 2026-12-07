const API = "/api";
let token = localStorage.getItem("parkeaseToken") || "";
let currentUser = JSON.parse(localStorage.getItem("parkeaseUser") || "null");
let selectedSlot = null;
let allSlots = [];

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
  } catch (e) { toast(e.message, true); }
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
      return `<article class="booking-row"><div><h3>${escapeHtml(slot.slotNumber || b.slot?.slotNumber || "Parking slot")} · ${escapeHtml(slot.location || b.slot?.location || "")}</h3><p>${new Date(b.startTime).toLocaleString()} – ${new Date(b.endTime).toLocaleString()}<br>Vehicle: ${escapeHtml(b.vehicleNumber)} · ${b.hours} hour(s)</p></div><div class="booking-right"><b>₹${b.totalAmount}</b><span class="status ${b.status}">${b.status.toUpperCase()}</span>${b.status === "confirmed" ? `<div><button class="cancel-btn" data-cancel="${b._id}">Cancel booking</button></div>` : ""}</div></article>`;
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
    const [stats, slots] = await Promise.all([api("/admin/stats"), api("/slots")]);
    $("adminStats").innerHTML = [
      ["Total parking slots",stats.totalSlots],["Active bookings",stats.activeBookings],
      ["Registered users",stats.users],["Booking revenue",`₹${stats.revenue}`]
    ].map(([label,value]) => `<div class="stat-card"><span>${label}</span><b>${value}</b></div>`).join("");
    $("adminSlotList").innerHTML = slots.slots.map(s => `<div class="admin-slot"><span><b>${escapeHtml(s.slotNumber)}</b> · ${escapeHtml(s.location)} · ₹${s.pricePerHour}/hr</span><button class="delete-slot" data-delete="${s._id}">Delete</button></div>`).join("");
    document.querySelectorAll("[data-delete]").forEach(btn => btn.addEventListener("click", async () => {
      if (!confirm("Delete this slot?")) return;
      try { await api(`/admin/slots/${btn.dataset.delete}`, {method:"DELETE"}); toast("Slot deleted."); loadAdmin(); }
      catch(e) { toast(e.message, true); }
    }));
  } catch(e) { toast(e.message, true); }
}
document.querySelectorAll("[data-auth]").forEach(b => b.addEventListener("click", () => showAuth(b.dataset.auth)));
document.querySelectorAll("[data-switch]").forEach(b => b.addEventListener("click", () => showAuth(b.dataset.switch)));
$("loginFormEl").addEventListener("submit", async e => {
  e.preventDefault(); const body = Object.fromEntries(new FormData(e.target));
  try { const data = await api("/auth/login",{method:"POST",body:JSON.stringify(body)}); saveSession(data); toast("Welcome back!"); }
  catch(err) { toast(err.message,true); }
});
$("registerFormEl").addEventListener("submit", async e => {
  e.preventDefault(); const body = Object.fromEntries(new FormData(e.target));
  try { const data = await api("/auth/register",{method:"POST",body:JSON.stringify(body)}); saveSession(data); toast("Account created. Welcome to ParkEase!"); }
  catch(err) { toast(err.message,true); }
});
function saveSession(data) {
  token = data.token; currentUser = data.user;
  localStorage.setItem("parkeaseToken",token); localStorage.setItem("parkeaseUser",JSON.stringify(currentUser));
  showApp();
}
$("logoutBtn").addEventListener("click", () => {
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
  const body = {
    slotId: selectedSlot._id, startTime: selectedStart().toISOString(),
    hours: Number($("duration").value),
    vehicleNumber: new FormData(e.target).get("vehicleNumber")
  };
  try {
    await api("/bookings",{method:"POST",body:JSON.stringify(body)});
    closeBooking(); toast("Your parking space is confirmed!"); showView("bookings");
  } catch(err) { toast(err.message,true); }
});
$("addSlotForm").addEventListener("submit", async e => {
  e.preventDefault(); const body = Object.fromEntries(new FormData(e.target));
  body.pricePerHour = Number(body.pricePerHour); body.features = ["CCTV"];
  try { await api("/admin/slots",{method:"POST",body:JSON.stringify(body)}); e.target.reset(); toast("New parking slot added."); loadAdmin(); }
  catch(err) { toast(err.message,true); }
});

if (token && currentUser) showApp(); else showAuth("login");
