// GIZMO 64 multiplayer. Load after the main game script.
(() => {
const PUBLIC_ROOM = "tHe aMazING hoUSE";
const BROKER = "wss://broker.emqx.io:8084/mqtt";   // free public relay
const PREFIX = "gizmo64-aranvg/v1/";
const myId = Math.random().toString(36).slice(2, 10);
const enc = new TextEncoder(), dec = new TextDecoder();

// ----- Same island for everyone -----
let seed = 64;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const spot = (min, range) => {
  const a = rand() * Math.PI * 2, r = min + rand() * range;
  return [Math.cos(a) * r, Math.sin(a) * r];
};
const trunks = scene.children.filter(o => o.isMesh && o.geometry.type === "CylinderGeometry");
const tops = scene.children.filter(o => o.isMesh && o.geometry.type === "ConeGeometry");
trunks.forEach((t, i) => {
  const [x, z] = spot(15, 30);
  t.position.x = tops[i].position.x = x;
  t.position.z = tops[i].position.z = z;
});
turnips.forEach(t => { const [x, z] = spot(3, 35); t.position.x = x; t.position.z = z; });

// ----- Settings UI -----
const ui = document.createElement("div");
ui.innerHTML = `
  <h3 style="margin-top:18px">Multiplayer</h3>
  <p id="mpStatus" role="status" style="margin:0 0 10px;font-weight:bold">Connecting...</p>
  <input id="mpName" placeholder="Room name" maxlength="40" autocomplete="off">
  <input id="mpPass" type="password" placeholder="Password" maxlength="64" autocomplete="off">
  <button id="mpJoin">Join room</button>
  <button id="mpCreate">Create room</button>
  <button id="mpPublic">Back to public room</button>`;
ui.querySelectorAll("input,button").forEach(el => {
  el.style.cssText = "width:100%;margin-bottom:8px;padding:9px;border-radius:8px;border:2px solid #78421e;font:inherit";
});
document.getElementById("settingsPanel").appendChild(ui);
const $ = id => document.getElementById(id);
const hud = document.createElement("div");
hud.style.cssText = "font-size:16px;margin-top:6px";
$("ui").appendChild(hud);

// ----- Rooms -----
const publicRoom = { name: PUBLIC_ROOM, topic: PREFIX + "public", key: null };
let room = publicRoom;
let probe = null;           // a private room being checked
const others = new Map();   // id -> { mesh, target, turn, char, seen }

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function privateRoom(name, pass) {
  const id = name.toLowerCase();
  const hash = await crypto.subtle.digest("SHA-256", enc.encode("room:" + id));
  const topic = PREFIX + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode(PREFIX + id), iterations: 150000, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return { name, topic, key };
}

// Private room messages are encrypted with a key made from the password
async function send(r, data) {
  let out = JSON.stringify(data);
  if (r.key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const d = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, r.key, enc.encode(out));
    out = JSON.stringify({ iv: b64(iv), d: b64(d) });
  }
  if (client.connected) client.publish(r.topic, out);
}

async function open(r, msg) {
  if (!r.key) return msg;
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(msg.iv) }, r.key, unb64(msg.d));
  return JSON.parse(dec.decode(plain));
}

const sendState = () => send(room, {
  id: myId, c: currentCharacter,
  x: +gizmo.position.x.toFixed(2), y: +gizmo.position.y.toFixed(2),
  z: +gizmo.position.z.toFixed(2), r: +gizmo.rotation.y.toFixed(2)
});

function removePlayer(id) {
  const p = others.get(id);
  if (p) { scene.remove(p.mesh); others.delete(id); }
}

function updatePlayer(m) {
  if (!m || m.id === myId || typeof m.id !== "string") return;
  if (m.bye) return removePlayer(m.id);
  if (![m.x, m.y, m.z, m.r].every(Number.isFinite) || !["gizmo", "packy"].includes(m.c)) return;
  let p = others.get(m.id);
  if (p && p.char !== m.c) { removePlayer(m.id); p = null; }
  if (!p) {
    if (others.size >= 20) return;
    const mesh = new THREE.Group();
    const model = CHARACTERS[m.c].model.clone();
    model.visible = true;
    mesh.add(model);
    mesh.position.set(m.x, m.y, m.z);
    scene.add(mesh);
    p = { mesh, char: m.c, target: new THREE.Vector3() };
    others.set(m.id, p);
  }
  p.target.set(m.x, m.y, m.z);
  p.turn = m.r;
  p.seen = Date.now();
}

// ----- Connection -----
if (!window.mqtt) { $("mpStatus").textContent = "Multiplayer couldn't load."; return; }
const client = mqtt.connect(BROKER);

client.on("connect", () => { client.subscribe(room.topic); showStatus(); });
client.on("close", () => { $("mpStatus").textContent = hud.textContent = "Offline, reconnecting..."; });

client.on("message", async (topic, raw) => {
  let msg;
  try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
  if (!msg) return;
  if (msg.probe) {   // someone is checking whether this room is open
    if (topic === room.topic && msg.probe !== myId) sendState();
    return;
  }
  const check = probe;
  if (check && topic === check.room.topic) {
    check.heard = true;
    try { await open(check.room, msg); check.unlocked = true; } catch (e) {}
    return;
  }
  const r = room;
  if (topic !== r.topic) return;
  try {
    const data = await open(r, msg);
    if (r === room) updatePlayer(data);
  } catch (e) {}   // wrong key or junk: ignore
});

function showStatus() {
  const text = `${room.name} (${others.size + 1} online)`;
  $("mpStatus").textContent = "In " + text;
  hud.textContent = text;
}

async function moveTo(next) {
  await send(room, { id: myId, bye: true });
  if (next.topic !== room.topic) {
    client.unsubscribe(room.topic);
    client.subscribe(next.topic);
  }
  room = next;
  [...others.keys()].forEach(removePlayer);
  showStatus();
  sendState();
}

let busy = false;
async function enter(creating) {
  const name = $("mpName").value.trim(), pass = $("mpPass").value;
  const say = t => { $("mpStatus").textContent = t; };
  if (busy) return;
  if (!name || !pass) return say("Enter a room name and password.");
  if (!client.connected) return say("Not connected yet. Try again in a moment.");
  busy = true;
  say("Checking room...");
  try {
    const next = await privateRoom(name, pass);
    if (next.topic === room.topic) return say("You're already in that room.");
    const check = probe = { room: next, heard: false, unlocked: false };
    client.subscribe(next.topic, () => client.publish(next.topic, JSON.stringify({ probe: myId })));
    await new Promise(done => setTimeout(done, 3000));
    probe = null;
    let error = "";
    if (creating && check.heard) error = "That room name is taken.";
    if (!creating && !check.heard) error = "No open room has that name.";
    else if (!creating && !check.unlocked) error = "Wrong password.";
    if (error) { client.unsubscribe(next.topic); return say(error); }
    await moveTo(next);
    $("mpPass").value = "";
  } finally { busy = false; }
}

$("mpJoin").onclick = () => enter(false);
$("mpCreate").onclick = () => enter(true);
$("mpPublic").onclick = () => { if (!busy && room !== publicRoom) moveTo(publicRoom); };
window.addEventListener("pagehide", () => { send(room, { id: myId, bye: true }); });

// Send my position 10 times a second, drop players who went quiet
setInterval(() => {
  if (!client.connected) return;
  sendState();
  others.forEach((p, id) => { if (Date.now() - p.seen > 8000) removePlayer(id); });
  if (!busy && !settingsOpen) showStatus();
  else hud.textContent = `${room.name} (${others.size + 1} online)`;
}, 100);

// Smooth other players' movement
(function smooth() {
  requestAnimationFrame(smooth);
  others.forEach(p => {
    p.mesh.position.lerp(p.target, 0.25);
    const d = p.turn - p.mesh.rotation.y;
    p.mesh.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * 0.25;
  });
})();
})();
