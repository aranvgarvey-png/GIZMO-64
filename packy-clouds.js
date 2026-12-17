// Packy's long jump + dive, and level 2: Cotton Candy Clouds
(() => {
const message = document.getElementById("message");
function say(text) {
  message.textContent = text;
  setTimeout(() => { if (message.textContent === text) message.textContent = ""; }, 1600);
}
document.getElementById("help").insertAdjacentHTML("beforeend",
  "<br>Q - Long Jump (Packy, while moving)<br>E - Dive (Packy, in the air)");

// ===== PACKY MOVES =====
let move = null; // {type, x, z, speed}
let dived = false;

const grounded = () => verticalVelocity === 0 && jumpCount === 0;

function startMove(type, speed, lift) {
  move = { type, speed, x: -Math.sin(gizmo.rotation.y), z: -Math.cos(gizmo.rotation.y) };
  verticalVelocity = lift;
  jumpCount = 2; // no double jump during a move
  moveTarget = null;
  marker.visible = false;
}

function endMove() {
  move = null;
  pigModel.rotation.x = 0;
  WALK_SPEED = CHARACTERS[currentCharacter].walk;
  RUN_SPEED = CHARACTERS[currentCharacter].run;
}

window.addEventListener("keydown", e => {
  if (settingsOpen || e.repeat || currentCharacter !== "packy") return;
  const moving = Math.hypot(velocity.x, velocity.z) > 0.03;
  if (e.code === "KeyQ" && grounded() && moving) startMove("long", 0.3, 0.17);
  if (e.code === "KeyE" && !grounded() && !dived) {
    dived = true;
    startMove("dive", 0.26, 0.09);
  }
});

// ===== LEVEL 2 =====
let level = 1, travelling = false, got = 0;
const candies = [];
const START = new THREE.Vector3(0, 41.05, 0);
const level1 = scene.children.filter(o => !o.isLight && o !== gizmo && o !== marker);
const pink = new THREE.MeshLambertMaterial({ color: 0xff9fd0 });
const blue = new THREE.MeshLambertMaterial({ color: 0x9fdcff });
const stick = new THREE.MeshLambertMaterial({ color: 0xffffff });

function cloudIsland(x, y, z, size, mat) {
  platform(x, y, z, size);
  const mesh = platforms[platforms.length - 1].mesh;
  mesh.material = mat;
  clickSurfaces.push(mesh);
  const h = size / 2;
  for (let i = -h; i <= h; i += size / 4) {
    for (const [px, pz] of [[i, -h], [i, h], [-h, i], [h, i]]) {
      sphere(mesh, px, -0.35, pz, 0.8, 0.7, 0.8, mat);
    }
  }
}

function candy(x, y, z, mat) {
  const group = new THREE.Group();
  sphere(group, 0, 0.35, 0, 0.4, 0.45, 0.4, mat);
  sphere(group, 0, -0.25, 0, 0.05, 0.4, 0.05, stick);
  group.position.set(x, y, z);
  scene.add(group);
  candies.push(group);
}

function respawn() {
  endMove();
  gizmo.position.copy(START);
  velocity.set(0, 0, 0);
  verticalVelocity = 0;
  moveTarget = null;
  marker.visible = false;
}

function enterClouds() {
  level = 2;
  level1.forEach(o => o.visible = false);
  platforms.length = 0;
  clickSurfaces.length = 0;
  scene.background.set(0xffd6ef);
  scene.fog.color.set(0xffd6ef);

  // x, height, z, size
  [[0,40,0,8], [0,41,-9.5,5], [7,42,-14,5], [15,43,-14,5], [15,44,-23,6], [4,44,-25,5], [-7,44,-25,6]]
    .forEach(([x, y, z, size], i) => {
      cloudIsland(x, y, z, size, i % 2 ? blue : pink);
      if (i > 0) {
        const mat = i % 2 ? pink : blue;
        candy(x - 1.2, y + 1.6, z, mat);
        candy(x + 1.2, y + 1.6, z, mat);
      }
    });

  document.getElementById("ui").innerHTML = '🍭 COTTON CANDY: <span id="candy">0</span>/12';
  respawn();
  say("COTTON CANDY CLOUDS!");
}

// ===== HOOK INTO THE GAME LOOP =====
const gameFrame = animate;
let last = performance.now();

animate = function () {
  const now = performance.now();
  const frame = Math.min((now - last) / 1000, 0.04) * 60;
  last = now;

  if (move && currentCharacter !== "packy") endMove();
  if (move) {
    WALK_SPEED = RUN_SPEED = move.speed;
    const steering = keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD || moveTarget;
    const boost = steering ? 1 : 1 / Math.pow(FRICTION, frame); // cancels friction
    velocity.x = move.x * move.speed * boost;
    velocity.z = move.z * move.speed * boost;
    pigModel.rotation.x = move.type === "dive" ? -1.1 : -0.35;
  }

  gameFrame();

  if (grounded()) {
    dived = false;
    if (move) endMove();
  }

  if (level === 1 && score === 35 && !travelling) {
    travelling = true;
    setTimeout(enterClouds, 1800);
  }

  if (level === 2) {
    if (gizmo.position.y < 33) {
      respawn();
      say("WHOOPS! TRY AGAIN");
    }
    for (let i = candies.length - 1; i >= 0; i--) {
      candies[i].rotation.y += 0.03 * frame;
      if (gizmo.position.distanceTo(candies[i].position) < 1.8) {
        scene.remove(candies[i]);
        candies.splice(i, 1);
        got++;
        document.getElementById("candy").textContent = got;
        say(got === 12 ? "YOU BEAT THE CLOUDS! 🏆" : "SWEET! +1");
      }
    }
  }
};

// Testing shortcut: add ?level=2 to the address
if (new URLSearchParams(location.search).get("level") === "2") {
  travelling = true;
  enterClouds();
}
})();
