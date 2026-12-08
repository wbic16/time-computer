// The Room — Ultima's spatial lab (ULTIMA-SPATIAL.md).
//
// A window, not an emulator: each of the 25 workstations
// is a Bux box running natively on its ranch node (the
// bux box server). This page ray-casts the room, draws
// each monitor from that station's live framebuffer
// stream (phosphor surface: per-cell excitation and
// decay, 1977a orange), and sends interaction — plugs,
// switches, keys — to the box servers, which own the
// physical graph. A station whose node is unreachable
// renders present and dark.
//
// Room v2 (Will's played findings, 2026-12-07): five
// lights per workstation — ceiling panel, desk lamp,
// phosphor, power LED, under-shelf strip — so the room
// is workable with every machine off, and furniture: a
// chair and a shelf hutch at every desk, wall shelving,
// a clock, a whiteboard, posters, plants, a rug.
//
// Room v3 (Will's rulings, 2026-12-07): the library in
// prominent view on the north wall — Knuth, Kurzweil,
// Asimov, and the reading list as named spines under a
// drawn title board; Grady's library wing off the east
// wall, opened by an unlock that is hospitality, not
// access control; and a working 1978 calculator on the
// side table by the door.
//
// Room v4 (Will's ruling, 2026-12-07): "use reverse
// proxies to serve traffic, once users have
// authenticated via phext.tech SSO." Served from the
// public origin, the Room reaches the boxes through
// same-origin reverse-proxy paths (/box/<node>/)
// gated on a phext.tech SSO session, and bounces a
// signed-out visitor through sign-in — once, never in
// a loop. On the tailnet it keeps reaching the boxes
// directly, exactly as it always has.
//
// Room v5 SPIKE (Will's ask, 2026-12-07: "explore
// running the machines locally on the user's browser,
// via wasm" — the exploration is in the Reboot
// record, LOCAL-WASM-EXPLORATION.md): with ?local=1,
// the station you are standing at binds to a
// LocalBox — the same box contract, honoured by the
// shipping WASM in this tab. A local machine is a
// guest instrument, never the station: it performs
// no phext writes and no box-server writes, its
// state dies with the tab, and the station list
// badges it "· local guest". The one-writer rule
// holds: a station's phext has exactly one writer —
// its box.
//
// Room v6 (Will's ruling, 2026-12-08): "focus on
// library computer lab vibes, daylight streaming in,
// a park in the distance, city life going about its
// business." The east wall becomes a window wall —
// two glass bays opening on a drawn park-and-skyline
// vista — and daylight joins the light model as
// ambient and sun pools. The vista lives: walkers, a
// cyclist, traffic, birds, on wall-clock loops,
// scenery only — it never touches a machine. The
// screens do not change: orange-on-black phosphor is
// founding canon, in any light.
//
// Plain JS, no dependencies. Copyright (c) 2026
// Phext, Inc. MIT license.

const VW = 480, VH = 300, FB_W = 280, FB_H = 192, FB_LEN = FB_W * FB_H;
const FOV = 66 * Math.PI / 180;
const PROJ = (VW / 2) / Math.tan(FOV / 2);
const CAM_H = 1.6;
const DECAY = 0.72; // per 1/60 s, the lab's phosphor constant

const stage = document.getElementById('stage');
const statusEl = document.getElementById('status');
const promptEl = document.getElementById('prompt');
const listEl = document.getElementById('stationlist');
const canvas = document.createElement('canvas');
canvas.width = VW;
canvas.height = VH;
stage.appendChild(canvas);
const ctx = canvas.getContext('2d');
const img = ctx.createImageData(VW, VH);

const cam = { x: 0, z: -3.2, yaw: 0 };
const keysDown = {};
let stations = [];
let boxes = [];       // raycast AABBs
let interactables = []; // subset of boxes
let fixtures = [];    // the five lights per station

// ---------------------------------------------------------------------------
// geometry

function addBox(list, x0, y0, z0, x1, y1, z1, type, station, color, field) {
  const b = { x0, y0, z0, x1, y1, z1, type, station, color, field: field || null };
  list.push(b);
  return b;
}

function addFixture(station, kind, x, y, z, radius, color, intensity) {
  const f = { station, kind, x, y, z, radius, color, intensity };
  fixtures.push(f);
  return f;
}

// ---------------------------------------------------------------------------
// Room v3 — the library, Grady's wing, and the 1978
// calculator (Will's rulings, 2026-12-07): "make sure
// Knuth, Kurzweil, Asimov, and every book on the reading
// list are in prominent view"; "add an unlock for grady
// if he ever visits - it opens his library wing";
// "Include a 1978 calculator".
//
// Drawn surfaces: boards and the calculator's face are
// textures painted with the house 6x7 font (bux's
// src/textfont.rs, codes $20-$5F, bit 5 = leftmost
// pixel) and sampled by the raycaster the way the
// phosphor screens are — a surface mechanism, extended
// from bars and blocks to real letterforms.

const FONT6X7 = [[0,0,0,0,0,0,0],[8,8,8,8,8,0,8],[20,20,20,0,0,0,0],[20,20,63,20,20,63,20],[8,31,42,30,21,62,8],[49,50,2,4,8,19,17],[24,36,40,16,42,36,26],[8,8,16,0,0,0,0],[2,4,8,8,8,4,2],[16,8,4,4,4,8,16],[0,42,28,62,28,42,0],[0,8,8,63,8,8,0],[0,0,0,0,8,8,16],[0,0,0,63,0,0,0],[0,0,0,0,0,0,8],[1,2,2,4,8,8,16],[30,33,33,33,33,33,30],[8,24,8,8,8,8,28],[30,33,1,2,4,8,63],[30,33,1,14,1,33,30],[2,6,10,18,63,2,2],[63,32,62,1,1,33,30],[30,32,32,62,33,33,30],[63,1,2,2,4,4,4],[30,33,33,30,33,33,30],[30,33,33,31,1,1,30],[0,8,8,0,0,8,8],[0,8,8,0,0,8,16],[2,4,8,16,8,4,2],[0,0,63,0,63,0,0],[16,8,4,2,4,8,16],[30,33,1,2,4,0,4],[30,33,46,42,40,33,30],[30,33,33,63,33,33,33],[62,33,33,62,33,33,62],[30,32,32,32,32,32,30],[60,34,34,34,34,34,60],[63,32,32,62,32,32,63],[63,32,32,62,32,32,32],[30,32,32,46,34,34,28],[33,33,33,63,33,33,33],[28,8,8,8,8,8,28],[7,1,1,1,1,33,18],[33,34,36,56,36,34,33],[32,32,32,32,32,32,63],[33,51,42,42,33,33,33],[33,33,49,41,37,35,33],[30,33,33,33,33,33,30],[62,33,33,62,32,32,32],[30,33,33,33,41,36,26],[62,33,33,62,40,36,34],[31,32,32,30,1,1,62],[63,8,8,8,8,8,8],[33,33,33,33,33,33,30],[33,33,33,33,33,18,12],[33,33,33,42,42,51,33],[33,18,12,12,18,18,33],[33,18,18,12,8,8,8],[63,1,2,4,8,16,63],[15,8,8,8,8,8,15],[16,8,8,4,2,2,1],[60,4,4,4,4,4,60],[8,20,0,0,0,0,0],[0,0,0,0,0,0,63]];

function makeTex(w, h) { return { w, h, data: new Uint8Array(w * h * 3) }; }

function texFill(tex, x0, y0, x1, y1, rgb) {
  x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0);
  x1 = Math.min(tex.w, x1 | 0); y1 = Math.min(tex.h, y1 | 0);
  for (let y = y0; y < y1; y++) {
    let o = (y * tex.w + x0) * 3;
    for (let x = x0; x < x1; x++) {
      tex.data[o] = rgb[0]; tex.data[o + 1] = rgb[1]; tex.data[o + 2] = rgb[2];
      o += 3;
    }
  }
}

// Draws uppercase text (the font carries $20-$5F);
// returns the width drawn. Advance is 7*scale.
function texText(tex, x, y, text, scale, rgb) {
  let cx = x;
  for (const ch0 of String(text)) {
    let code = ch0.toUpperCase().charCodeAt(0) - 0x20;
    if (code < 0 || code > 63) code = 0;
    const glyph = FONT6X7[code];
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 6; c++) {
        if ((glyph[r] >> (5 - c)) & 1) {
          texFill(tex, cx + c * scale, y + r * scale, cx + (c + 1) * scale, y + (r + 1) * scale, rgb);
        }
      }
    }
    cx += 7 * scale;
  }
  return cx - x;
}

function libraryBoardTexture() {
  const tex = makeTex(1024, 200);
  texFill(tex, 0, 0, 1024, 200, [233, 226, 209]);
  texFill(tex, 0, 0, 1024, 8, [150, 60, 40]);
  texFill(tex, 0, 192, 1024, 200, [150, 60, 40]);
  const ink = [32, 27, 22], accent = [178, 84, 30];
  const tw = 'THE LIBRARY'.length * 7 * 4;
  texText(tex, (1024 - tw) / 2, 16, 'THE LIBRARY', 4, ink);
  texFill(tex, 48, 56, 976, 60, accent);
  texText(tex, 48, 72, 'KNUTH - THE ART OF COMPUTER PROGRAMMING', 3, ink);
  texText(tex, 48, 106, 'KURZWEIL - THE SINGULARITY IS NEAR+NEARER', 3, ink);
  texText(tex, 48, 140, 'ASIMOV - FOUNDATION TRILOGY - I, ROBOT', 3, ink);
  texText(tex, 48, 174 - 6, 'PLUS THE READING LIST - 19 BOOKS BELOW', 3, accent);
  return tex;
}

function wingBoardTexture() {
  const tex = makeTex(512, 128);
  texFill(tex, 0, 0, 512, 128, [233, 226, 209]);
  texFill(tex, 0, 0, 512, 6, [150, 60, 40]);
  texFill(tex, 0, 122, 512, 128, [150, 60, 40]);
  const ink = [32, 27, 22], accent = [178, 84, 30];
  let tw = 'THE LIBRARY WING'.length * 7 * 3;
  texText(tex, (512 - tw) / 2, 20, 'THE LIBRARY WING', 3, ink);
  tw = 'IT OPENS FOR GRADY'.length * 7 * 3;
  texText(tex, (512 - tw) / 2, 66, 'IT OPENS FOR GRADY', 3, accent);
  return tex;
}

// --- shared v3 state -------------------------------------------------------

let libraryBooks = [];   // books.json entries, in file order
let unlocks = {};        // unlocks.json: name -> {opens, note}
// Unlocks are hospitality, not access control: a name
// in unlocks.json is a standing invitation, and the
// room simply keeps its promises. There is no auth
// here and none is implied — anyone may arrive under
// any name; the wing opens for the name, as a host
// would open a door for an expected guest.
const wing = { doorOpen: false, lightsOn: false, unlocked: false, welcomed: false, guest: 'guest', guestName: 'guest' };
let doorBox = null, doorT = 0;
const DOOR_Z0 = 7.6, DOOR_Z1 = 8.8;
const wingLights = [
  { x: 12.9, y: 3.1, z: 8.3, radius: 4.6, color: [1.0, 0.95, 0.85], intensity: 0.9 },
  { x: 13.76, y: 1.1, z: 9.4, radius: 2.6, color: [1.0, 0.85, 0.58], intensity: 0.8 },
];
let calcTex = null;


function buildRoom(roster, booksData) {
  boxes = [];
  interactables = [];
  fixtures = [];
  // walls
  addBox(boxes, -10.2, 0, -4.6, 10.2, 3.2, -4.3, 'wall', -1, [26, 20, 15]);
  addBox(boxes, -10.2, 0, 19.4, 10.2, 3.2, 19.7, 'wall', -1, [26, 20, 15]);
  addBox(boxes, -10.2, 0, -4.6, -9.9, 3.2, 19.7, 'wall', -1, [22, 17, 13]);
  // the east wall is the window wall (v6): two glass
  // bays with piers between — the bays are open
  // geometry, so a ray through them leaves the room
  // for the vista beyond. The wall still leaves a
  // doorway at z 7.6..8.8 — Grady's library wing
  // lies beyond it
  addBox(boxes, 9.9, 0, -4.6, 10.2, 3.2, -4.2, 'wall', -1, [22, 17, 13]);
  addBox(boxes, 9.9, 0, 4.6, 10.2, 3.2, 7.6, 'wall', -1, [22, 17, 13]);
  addBox(boxes, 9.9, 0, 8.8, 10.2, 3.2, 15.8, 'wall', -1, [22, 17, 13]);
  addBox(boxes, 9.9, 0, 19.3, 10.2, 3.2, 19.7, 'wall', -1, [22, 17, 13]);
  for (const fz of [-4.2, -1.9, 0.4, 2.7, 4.6, 15.8, 17.55, 19.3]) {
    addBox(boxes, 9.9, 0, fz - 0.055, 10.2, 3.2, fz + 0.055, 'windowframe', -1, [56, 48, 42]);
  }
  addBox(boxes, 9.9, 2.1, 7.6, 10.2, 3.2, 8.8, 'door', -1, [22, 17, 13]);
  buildRoomFurniture();
  buildLibrary(booksData);
  buildWing();
  buildCalculator();
  buildVista();
  const bookCols = [[150, 60, 50], [60, 110, 160], [70, 140, 80], [190, 150, 60], [130, 90, 160]];
  roster.forEach((r, i) => {
    const col = i % 5, row = (i / 5) | 0;
    const cx = (col - 2) * 3.6, cz = 1.6 + row * 3.6;
    stations[i].cx = cx;
    stations[i].cz = cz;
    addBox(boxes, cx - 0.85, 0, cz - 0.45, cx + 0.85, 0.74, cz + 0.45, 'desk', i, [74, 54, 34]);
    addBox(boxes, cx + 0.18, 0.74, cz - 0.02, cx + 0.73, 0.94, cz + 0.46, 'box', i, [168, 152, 128]);
    addBox(boxes, cx - 0.48, 0.74, cz + 0.22, cx + 0.18, 1.26, cz + 0.34, 'monitor', i, [52, 46, 40]);
    addBox(boxes, cx - 0.44, 0.80, cz + 0.185, cx + 0.14, 1.20, cz + 0.215, 'screen', i, [0, 0, 0]);
    addBox(boxes, cx - 0.42, 0.74, cz - 0.24, cx + 0.10, 0.77, cz - 0.06, 'keyboard', i, [140, 128, 108]);
    const plug = (x, y, z, field, color) => {
      const b = addBox(boxes, x - 0.045, y - 0.045, z - 0.045, x + 0.045, y + 0.045, z + 0.045, 'plug', i, color, field);
      interactables.push(b);
    };
    plug(cx - 0.72, 0.82, cz + 0.32, 'power_cable', [196, 60, 44]);       // on the desk, back left
    plug(cx + 0.45, 1.00, cz + 0.22, 'video_cable', [70, 110, 200]);      // on top of the box
    plug(cx + 0.45, 0.84, cz - 0.065, 'box_switch', [230, 140, 40]);      // the box's front face
    plug(cx + 0.235, 0.88, cz + 0.28, 'monitor_switch', [240, 200, 90]);  // the monitor's right bezel

    // --- furniture at the desk -------------------------------------------
    // chair, tucked at the desk front
    addBox(boxes, cx - 0.28, 0.44, cz - 1.02, cx + 0.28, 0.49, cz - 0.58, 'chair', i, [110, 52, 46]);
    addBox(boxes, cx - 0.28, 0.49, cz - 1.06, cx + 0.28, 1.04, cz - 0.99, 'chair', i, [96, 46, 40]);
    addBox(boxes, cx - 0.05, 0, cz - 0.85, cx + 0.05, 0.44, cz - 0.75, 'chair', i, [36, 32, 28]);
    // cable tray under the desk
    addBox(boxes, cx - 0.8, 0.52, cz + 0.08, cx + 0.8, 0.58, cz + 0.42, 'tray', i, [30, 26, 22]);
    // shelf hutch behind the desk: floor-standing posts,
    // two boards, books on the lower, a storage box above
    addBox(boxes, cx - 0.84, 0, cz + 0.56, cx - 0.78, 2.06, cz + 0.64, 'shelf', i, [70, 52, 36]);
    addBox(boxes, cx + 0.78, 0, cz + 0.56, cx + 0.84, 2.06, cz + 0.64, 'shelf', i, [70, 52, 36]);
    addBox(boxes, cx - 0.84, 1.48, cz + 0.52, cx + 0.84, 1.53, cz + 0.68, 'shelf', i, [84, 62, 40]);
    addBox(boxes, cx - 0.84, 2.0, cz + 0.52, cx + 0.84, 2.05, cz + 0.68, 'shelf', i, [84, 62, 40]);
    let bx = cx - 0.7;
    for (let k = 0; k < 4; k++) {
      const bw = 0.05 + ((i * 7 + k * 13) % 5) * 0.012;
      const bh = 0.2 + ((i * 3 + k * 11) % 6) * 0.02;
      addBox(boxes, bx, 1.53, cz + 0.55, bx + bw, 1.53 + bh, cz + 0.65, 'book', i, bookCols[(i + k) % 5]);
      bx += bw + 0.03;
    }
    addBox(boxes, cx + 0.3, 2.05, cz + 0.54, cx + 0.68, 2.32, cz + 0.66, 'storage', i, [120, 104, 84]);

    // --- the five lights --------------------------------------------------
    // 1. ceiling panel above the station (always on)
    addBox(boxes, cx - 0.55, 3.06, cz - 0.35, cx + 0.55, 3.18, cz + 0.35, 'fixture', i, [255, 244, 214], 'ceiling');
    addFixture(i, 'ceiling', cx, 3.1, cz, 2.9, [1.0, 0.96, 0.86], 0.95);
    // 2. desk lamp: base, post, and a head that is the
    // station's fifth interactable (default ON, Room-local)
    addBox(boxes, cx - 0.68, 0.74, cz - 0.36, cx - 0.56, 0.77, cz - 0.24, 'lampbody', i, [40, 36, 32]);
    addBox(boxes, cx - 0.635, 0.77, cz - 0.325, cx - 0.605, 1.08, cz - 0.295, 'lampbody', i, [40, 36, 32]);
    const head = addBox(boxes, cx - 0.64, 1.06, cz - 0.37, cx - 0.52, 1.16, cz - 0.25, 'plug', i, [255, 190, 90], 'lamp');
    interactables.push(head);
    addFixture(i, 'lamp', cx - 0.58, 1.11, cz - 0.31, 2.3, [1.0, 0.86, 0.6], 0.95);
    // 3. the monitor's phosphor (machine-powered; its glow
    // rides the desk term in the renderer, as in v1)
    addFixture(i, 'phosphor', cx - 0.15, 1.0, cz + 0.2, 1.7, [1.0, 0.52, 0.06], -1);
    // 4. the box's power LED, proud of the front face
    addBox(boxes, cx + 0.605, 0.885, cz - 0.048, cx + 0.635, 0.915, cz - 0.02, 'led', i, [24, 30, 26]);
    addFixture(i, 'led', cx + 0.62, 0.9, cz - 0.03, 0.8, [0.45, 1.0, 0.55], 0.35);
    // 5. under-shelf strip light behind the desk (always on)
    addBox(boxes, cx - 0.7, 1.42, cz + 0.545, cx + 0.7, 1.47, cz + 0.6, 'fixture', i, [255, 214, 150], 'sconce');
    addFixture(i, 'sconce', cx, 1.45, cz + 0.57, 2.6, [1.0, 0.82, 0.55], 0.6);
  });
  buildLightGrid();
}

// Room-scale furniture: the lab as a place people work in.
function buildRoomFurniture() {
  const bookCols = [[150, 60, 50], [60, 110, 160], [70, 140, 80], [190, 150, 60], [130, 90, 160], [200, 200, 190]];
  // shelving along the west wall: three units, books aboard
  for (const z0 of [1.2, 7.2, 13.2]) {
    const seed = (z0 * 10) | 0;
    for (const y of [0.5, 1.1, 1.7]) {
      addBox(boxes, -9.88, y, z0, -9.5, y + 0.05, z0 + 4.4, 'shelf', -1, [84, 62, 40]);
    }
    addBox(boxes, -9.88, 0, z0, -9.5, 2.25, z0 + 0.06, 'shelf', -1, [70, 52, 36]);
    addBox(boxes, -9.88, 0, z0 + 4.34, -9.5, 2.25, z0 + 4.4, 'shelf', -1, [70, 52, 36]);
    for (const y of [0.55, 1.15, 1.75]) {
      let bz = z0 + 0.25;
      for (let k = 0; k < 7; k++) {
        const bw = 0.16 + ((seed + k * 7) % 4) * 0.05;
        const bh = 0.24 + ((seed + k * 5) % 5) * 0.04;
        addBox(boxes, -9.86, y, bz, -9.56, y + bh, bz + bw, 'book', -1, bookCols[(seed + k) % 6]);
        bz += bw + 0.09;
        if (bz > z0 + 4.0) break;
      }
    }
    addBox(boxes, -9.86, 1.75, z0 + 3.2, -9.58, 2.05, z0 + 3.9, 'storage', -1, [120, 104, 84]);
  }
  // wall clock on the north wall, hands at ten past ten
  addBox(boxes, -0.45, 2.15, -4.48, 0.45, 2.95, -4.38, 'clock', -1, [228, 224, 208]);
  addBox(boxes, -0.03, 2.52, -4.38, 0.03, 2.88, -4.34, 'clockhand', -1, [28, 26, 24]);
  addBox(boxes, 0.0, 2.5, -4.38, 0.3, 2.56, -4.34, 'clockhand', -1, [28, 26, 24]);
  // sign bars beside the clock
  const signCols = [[255, 150, 50], [255, 120, 40], [255, 170, 70], [255, 140, 45], [255, 110, 35], [255, 160, 60]];
  for (let k = 0; k < 6; k++) {
    addBox(boxes, -3.3 + k * 1.1, 2.62, -4.48, -2.5 + k * 1.1, 2.9, -4.38, 'sign', -1, signCols[k]);
  }
  // whiteboard on the east wall, with writing and a tray
  // (moved north in v3: the wing doorway took the
  // wall at z 7.6..8.8, where the board used to hang)
  addBox(boxes, 9.82, 1.0, 12.5, 9.9, 2.2, 15.5, 'whiteboard', -1, [222, 226, 222]);
  addBox(boxes, 9.79, 1.86, 13.0, 9.82, 1.92, 15.0, 'writing', -1, [60, 90, 160]);
  addBox(boxes, 9.79, 1.62, 13.0, 9.82, 1.68, 14.4, 'writing', -1, [180, 60, 50]);
  addBox(boxes, 9.79, 1.38, 13.0, 9.82, 1.44, 14.8, 'writing', -1, [60, 90, 160]);
  addBox(boxes, 9.8, 0.94, 12.5, 9.9, 1.0, 15.5, 'shelf', -1, [120, 116, 110]);
  // posters on the west wall
  addBox(boxes, -9.9, 1.25, -3.4, -9.84, 2.35, -1.9, 'poster', -1, [150, 60, 140]);
  addBox(boxes, -9.9, 1.55, -3.1, -9.83, 1.75, -2.2, 'poster', -1, [240, 200, 90]);
  addBox(boxes, -9.9, 1.25, 18.0, -9.84, 2.35, 19.3, 'poster', -1, [40, 120, 150]);
  // plants in three corners
  for (const [px, pz] of [[-9.25, -3.75], [9.25, 18.75], [-9.25, 18.75]]) {
    addBox(boxes, px - 0.22, 0, pz - 0.22, px + 0.22, 0.36, pz + 0.22, 'pot', -1, [122, 72, 42]);
    addBox(boxes, px - 0.3, 0.36, pz - 0.3, px + 0.3, 1.0, pz + 0.3, 'plant', -1, [44, 108, 50]);
    addBox(boxes, px - 0.18, 1.0, pz - 0.18, px + 0.18, 1.3, pz + 0.18, 'plant', -1, [54, 124, 58]);
  }
  // side table by the door, a book and a mug on it
  addBox(boxes, 2.25, 0, -3.8, 2.95, 0.56, -3.1, 'table', -1, [70, 52, 36]);
  addBox(boxes, 2.35, 0.56, -3.65, 2.7, 0.63, -3.3, 'book', -1, [150, 40, 40]);
  addBox(boxes, 2.78, 0.56, -3.35, 2.88, 0.66, -3.25, 'mug', -1, [205, 205, 200]);
}

// ---------------------------------------------------------------------------
// lighting: the fixtures' contribution, baked to a floor-plan
// grid. A shaded point only ever looks up its own cell, and a
// cell only ever sums the fixtures of the (at most four)
// stations whose centers bracket it — no per-pixel fixture
// loops. The grid rebuilds when a lamp toggles or an LED
// changes state. The phosphor is not baked: its glow rides
// the renderer's desk term, as in v1.

const GRID_X0 = -10.2, GRID_Z0 = -4.6, GRID_CELL = 0.3;
const GRID_NX = 87, GRID_NZ = 81;
let lightGrid = new Float32Array(GRID_NX * GRID_NZ * 3);
let lightSig = null;

function fixtureLight(f, x, z) {
  const dx = x - f.x, dz = z - f.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d >= f.radius) return 0;
  const t = 1 - d / f.radius;
  return f.intensity * t * t;
}

function stationLedLit(st) {
  return !!(st && st.state && st.state.physical && st.state.physical.power_cable && st.state.physical.box_switch);
}

function lightSignature() {
  let s = '';
  for (const st of stations) s += (st.lamp ? '1' : '0') + (stationLedLit(st) ? '1' : '0');
  return s + (wing.lightsOn ? 'W' : '-');
}

function buildLightGrid() {
  lightGrid = new Float32Array(GRID_NX * GRID_NZ * 3);
  const byStation = new Map();
  for (const f of fixtures) {
    if (f.kind === 'phosphor') continue;
    if (!byStation.has(f.station)) byStation.set(f.station, []);
    byStation.get(f.station).push(f);
  }
  for (let gz = 0; gz < GRID_NZ; gz++) {
    for (let gx = 0; gx < GRID_NX; gx++) {
      const x = GRID_X0 + (gx + 0.5) * GRID_CELL;
      const z = GRID_Z0 + (gz + 0.5) * GRID_CELL;
      const cf = (x + 7.2) / 3.6, rf = (z - 1.6) / 3.6;
      let r = 0, g = 0, b = 0;
      for (const ci of [Math.floor(cf), Math.ceil(cf)]) {
        for (const ri of [Math.floor(rf), Math.ceil(rf)]) {
          if (ci < 0 || ci > 4 || ri < 0 || ri > 4) continue;
          const idx = ri * 5 + ci;
          const st = stations[idx];
          const list = byStation.get(idx);
          if (!st || !list) continue;
          for (const f of list) {
            if (f.kind === 'lamp' && !st.lamp) continue;
            if (f.kind === 'led' && !stationLedLit(st)) continue;
            const v = fixtureLight(f, x, z);
            if (v > 0) { r += v * f.color[0]; g += v * f.color[1]; b += v * f.color[2]; }
          }
        }
      }
      const day = daylightAt(x, z);
      r += day[0]; g += day[1]; b += day[2];
      const o = (gz * GRID_NX + gx) * 3;
      lightGrid[o] = Math.min(1.5, r);
      lightGrid[o + 1] = Math.min(1.5, g);
      lightGrid[o + 2] = Math.min(1.5, b);
    }
  }
  if (wing.lightsOn) {
    for (const f of wingLights) {
      const gx0 = Math.max(0, ((f.x - f.radius - GRID_X0) / GRID_CELL) | 0);
      const gx1 = Math.min(GRID_NX - 1, ((f.x + f.radius - GRID_X0) / GRID_CELL) | 0);
      const gz0 = Math.max(0, ((f.z - f.radius - GRID_Z0) / GRID_CELL) | 0);
      const gz1 = Math.min(GRID_NZ - 1, ((f.z + f.radius - GRID_Z0) / GRID_CELL) | 0);
      for (let gz = gz0; gz <= gz1; gz++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const x = GRID_X0 + (gx + 0.5) * GRID_CELL;
          const z = GRID_Z0 + (gz + 0.5) * GRID_CELL;
          const v = fixtureLight(f, x, z);
          if (v <= 0) continue;
          const o = (gz * GRID_NX + gx) * 3;
          lightGrid[o] = Math.min(1.5, lightGrid[o] + v * f.color[0]);
          lightGrid[o + 1] = Math.min(1.5, lightGrid[o + 1] + v * f.color[1]);
          lightGrid[o + 2] = Math.min(1.5, lightGrid[o + 2] + v * f.color[2]);
        }
      }
    }
  }
  lightSig = lightSignature();
}

function lightAt(x, z) {
  let gx = ((x - GRID_X0) / GRID_CELL) | 0;
  let gz = ((z - GRID_Z0) / GRID_CELL) | 0;
  gx = Math.max(0, Math.min(GRID_NX - 1, gx));
  gz = Math.max(0, Math.min(GRID_NZ - 1, gz));
  const o = (gz * GRID_NX + gx) * 3;
  return [lightGrid[o], lightGrid[o + 1], lightGrid[o + 2]];
}

function castRay(dx, dz, maxT) {
  // slab test against every AABB; returns nearest hit
  let best = null;
  for (const b of boxes) {
    let tmin = 0, tmax = maxT || 1e9, axis = -1;
    // x slab
    if (Math.abs(dx) < 1e-9) {
      if (cam.x < b.x0 || cam.x > b.x1) continue;
    } else {
      let t1 = (b.x0 - cam.x) / dx, t2 = (b.x1 - cam.x) / dx;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) { tmin = t1; axis = 0; }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    // z slab
    if (Math.abs(dz) < 1e-9) {
      if (cam.z < b.z0 || cam.z > b.z1) continue;
    } else {
      let t1 = (b.z0 - cam.z) / dz, t2 = (b.z1 - cam.z) / dz;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) { tmin = t1; axis = 2; }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    // y slab (eye at CAM_H)
    {
      let t1 = (b.y0 - CAM_H) / 1, t2 = (b.y1 - CAM_H) / 1;
      void t1; void t2;
    }
    if (!best || tmin < best.t) {
      best = { t: tmin, box: b, axis, x: cam.x + dx * tmin, z: cam.z + dz * tmin };
    }
  }
  return best;
}


// ---------------------------------------------------------------------------
// Room v3 construction: the library on the north wall,
// Grady's wing off the east wall, the 1978 calculator
// on the side table by the door.

function buildLibrary(booksData) {
  libraryBooks = booksData || [];
  const caseCol = [58, 42, 30], boardCol = [84, 62, 40];
  // the case: back panel, sides, top, a cabinet base,
  // four shelf boards — against the north wall, facing
  // the door, so it is in the first view on entry
  addBox(boxes, -6.5, 0, 19.30, 6.5, 2.34, 19.38, 'bookcase', -1, [46, 34, 24]);
  addBox(boxes, -6.5, 0, 19.04, -6.42, 2.34, 19.38, 'bookcase', -1, caseCol);
  addBox(boxes, 6.42, 0, 19.04, 6.5, 2.34, 19.38, 'bookcase', -1, caseCol);
  addBox(boxes, -6.5, 2.26, 19.04, 6.5, 2.34, 19.38, 'bookcase', -1, caseCol);
  addBox(boxes, -6.42, 0, 19.06, 6.42, 0.50, 19.14, 'bookcase', -1, caseCol);
  const shelfTop = [0.55, 1.05, 1.55, 2.05];
  for (const top of shelfTop) {
    addBox(boxes, -6.42, top - 0.05, 19.04, 6.42, top, 19.38, 'bookcase', -1, boardCol);
  }
  // the books themselves: one spine box per entry,
  // colored from the data, each row's run centered
  const rows = [[], [], [], []];
  libraryBooks.forEach((e, idx) => { e._idx = idx; rows[Math.min(3, Math.max(0, e.row || 0))].push(e); });
  rows.forEach((rowBooks, r) => {
    const widths = rowBooks.map((e) => e.width || (0.05 + (e.title.length % 5) * 0.008));
    const total = widths.reduce((a, w) => a + w + 0.025, 0);
    let x = -total / 2;
    rowBooks.forEach((e, k) => {
      const w = widths[k];
      const h = 0.38 + ((e._idx * 7) % 3) * 0.02;
      const b = addBox(boxes, x, shelfTop[r], 19.10, x + w, shelfTop[r] + h, 19.30, 'book', -1, e.color);
      b.lib = e._idx;
      x += w + 0.025;
    });
  });
  // the title board above the case, a shade proud of
  // the back panel so aiming at it reads the board
  const tb = addBox(boxes, -3.3, 2.42, 19.26, 3.3, 3.06, 19.34, 'board', -1, [233, 226, 209]);
  tb.tex = libraryBoardTexture();
  tb.uMode = 'x';
}

function wingBookRun(axis, fixed, from, to, baseY, seed) {
  // a run of generic spines along a wing wall.
  // axis 'x': books march along x at fixed z (a north/
  // south case); axis 'z': along z at fixed x (east).
  const cols = [[150, 60, 50], [60, 110, 160], [70, 140, 80], [190, 150, 60], [130, 90, 160], [200, 200, 190]];
  let p = from;
  let k = 0;
  while (p < to - 0.1) {
    const w = 0.05 + ((seed + k * 7) % 4) * 0.012;
    const h = 0.3 + ((seed + k * 5) % 5) * 0.03;
    if (axis === 'x') addBox(boxes, p, baseY, fixed, p + w, baseY + h, fixed + 0.18, 'book', -1, cols[(seed + k) % 6]);
    else addBox(boxes, fixed, baseY, p, fixed + 0.18, baseY + h, p + w, 'book', -1, cols[(seed + k) % 6]);
    p += w + 0.025;
    k++;
  }
}

function buildWing() {
  const wallC = [26, 20, 15], wallC2 = [22, 17, 13];
  // the wing's own walls (the east wall of the lab is
  // split in buildRoom to leave the doorway)
  addBox(boxes, 10.2, 0, 11.4, 15.7, 3.2, 11.7, 'wall', -1, wallC);
  addBox(boxes, 10.2, 0, 5.1, 15.7, 3.2, 5.4, 'wall', -1, wallC);
  addBox(boxes, 15.4, 0, 5.1, 15.7, 3.2, 11.7, 'wall', -1, wallC2);
  // the door: closed it fills the doorway; open it
  // slides into the wall pocket beside it
  doorBox = addBox(boxes, 9.9, 0, DOOR_Z0, 10.2, 2.1, DOOR_Z1, 'door', -1, [122, 86, 52]);
  doorT = 0;
  // the wing's name board, on the wall beside the door
  // (not above it — the caster is y-blind, and a board
  // over the doorway would shadow the door itself)
  const nb = addBox(boxes, 9.82, 2.2, 9.5, 9.9, 2.78, 11.2, 'board', -1, [233, 226, 209]);
  nb.tex = wingBoardTexture();
  nb.uMode = 'zflip';
  // book-lined: cases on the north, south, east walls
  const caseCol = [58, 42, 30], boardCol = [84, 62, 40];
  addBox(boxes, 10.6, 0, 11.30, 15.0, 2.2, 11.38, 'bookcase', -1, caseCol);
  addBox(boxes, 10.6, 0, 5.42, 15.0, 2.2, 5.50, 'bookcase', -1, caseCol);
  addBox(boxes, 15.30, 0, 6.0, 15.38, 2.2, 10.8, 'bookcase', -1, caseCol);
  for (const top of [0.6, 1.15, 1.7]) {
    addBox(boxes, 10.6, top - 0.05, 11.06, 15.0, top, 11.38, 'bookcase', -1, boardCol);
    addBox(boxes, 10.6, top - 0.05, 5.42, 15.0, top, 5.74, 'bookcase', -1, boardCol);
    wingBookRun('x', 11.12, 10.8, 14.8, top, (top * 10) | 0);
    wingBookRun('x', 5.50, 10.8, 14.8, top, ((top * 10) | 0) + 3);
  }
  for (const top of [0.6, 1.15, 1.7]) {
    addBox(boxes, 15.06, top - 0.05, 6.0, 15.38, top, 10.8, 'bookcase', -1, boardCol);
    wingBookRun('z', 15.12, 6.2, 10.6, top, ((top * 10) | 0) + 6);
  }
  // a desk and a reading chair in the middle of the wing
  addBox(boxes, 12.4, 0, 8.7, 14.0, 0.74, 9.7, 'desk', -1, [74, 54, 34]);
  addBox(boxes, 12.9, 0.44, 7.78, 13.5, 0.49, 8.22, 'chair', -1, [110, 52, 46]);
  addBox(boxes, 12.9, 0.49, 7.70, 13.5, 1.04, 7.78, 'chair', -1, [96, 46, 40]);
  addBox(boxes, 13.15, 0, 7.95, 13.25, 0.44, 8.05, 'chair', -1, [36, 32, 28]);
  // the wing's lights: a ceiling panel and a desk lamp,
  // dark until the wing is opened for its guest
  addBox(boxes, 12.2, 3.06, 7.6, 13.6, 3.18, 9.0, 'wingfixture', -1, [255, 244, 214], 'wing');
  addBox(boxes, 13.68, 0.74, 9.32, 13.84, 0.78, 9.48, 'lampbody', -1, [40, 36, 32]);
  addBox(boxes, 13.70, 1.0, 9.30, 13.86, 1.12, 9.50, 'wingfixture', -1, [255, 190, 90], 'wing');
}

// --- guests and the wing door ----------------------------------------------

// ---------------------------------------------------------------------------
// Room v6 — daylight (Will's ruling, 2026-12-08):
// "focus on library computer lab vibes, daylight
// streaming in, a park in the distance, city life
// going about its business."
//
// The east wall becomes a window wall: two glass bays
// (the piers, the wing doorway, and the whiteboard
// stay solid) open onto a drawn vista — a park in
// front of a city skyline, one backdrop plane east of
// the room, textured the way the library board is.
// Daylight joins the baked light model: a warm
// ambient everywhere, and sun pools thrown west from
// each bay across the floor. The vista is alive —
// walkers, a cyclist, traffic, birds — on wall-clock
// loops. The life is scenery: visualizer-side only,
// driven by the wall clock, never reading or writing
// a machine's state (the async rule cuts both ways).
// Grady's wing gets no window of its own: its east
// wall is book-lined floor to ceiling, so the wing
// borrows the lab's daylight through its open door.

const DAY_BAYS = [[-4.2, 4.6], [15.8, 19.3]]; // the glass, z-ranges on the east wall

const LIFE_PROMPT = {
  walker: 'Someone strolling the park path',
  cyclist: 'A cyclist on the park path',
  car: 'Traffic on the far street',
  bird: 'Birds over the park',
};

let vistaTex = null;
const vistaLife = [];

function vistaTexture() {
  const W = 2048, H = 512;
  const tex = makeTex(W, H);
  let rng = 20261208;
  const rnd = () => (rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  // sky: pale morning blue, warmer toward the horizon
  for (let y = 0; y < 252; y++) {
    const t = y / 252;
    texFill(tex, 0, y, W, y + 1, [166 + 38 * t, 195 + 24 * t, 228 + 10 * t]);
  }
  // the sun's glow, low over the park
  for (const [r, c] of [[170, [240, 236, 208]], [115, [246, 242, 220]], [64, [252, 248, 232]]]) {
    texFill(tex, 1350 - r, 150 - r * 0.55, 1350 + r, 150 + r * 0.55, c);
  }
  // the skyline: hazy towers standing on the horizon
  const HORIZON = 302;
  let x = -40;
  while (x < W + 40) {
    const bw = 60 + rnd() * 150;
    const bh = 55 + rnd() * 135;
    const tone = 0.8 + rnd() * 0.34;
    texFill(tex, x, HORIZON - bh, x + bw, HORIZON,
      [Math.min(255, 126 * tone), Math.min(255, 145 * tone), Math.min(255, 170 * tone)]);
    const wins = (rnd() * 7) | 0;
    for (let k = 0; k < wins; k++) {
      const wx = x + 6 + rnd() * Math.max(4, bw - 14);
      const wy = HORIZON - bh + 8 + rnd() * Math.max(4, bh - 20);
      texFill(tex, wx, wy, wx + 5, wy + 7, rnd() > 0.5 ? [255, 216, 150] : [232, 238, 242]);
    }
    x += bw + 6 + rnd() * 42;
  }
  // the far street at the skyline's feet
  texFill(tex, 0, HORIZON, W, HORIZON + 14, [106, 102, 98]);
  texFill(tex, 0, HORIZON + 6, W, HORIZON + 8, [198, 192, 178]);
  // the park: green falling away from the street
  for (let y = HORIZON + 14; y < H; y++) {
    const t = (y - HORIZON - 14) / (H - HORIZON - 14);
    texFill(tex, 0, y, W, y + 1, [100 - 26 * t, 142 - 28 * t, 76 - 18 * t]);
  }
  // the path, a pale curve stepping across the park
  for (let px = -60; px < W + 60; px += 46) {
    const py = 404 + Math.sin(px * 0.0016) * 24;
    texFill(tex, px, py, px + 52, py + 20, [198, 184, 150]);
  }
  // tree masses along the street and through the park
  const greens = [[56, 100, 46], [72, 118, 54], [92, 138, 66], [110, 154, 84]];
  for (let k = 0; k < 90; k++) {
    const tx = rnd() * W, ty = HORIZON + 20 + rnd() * 128;
    const s = 16 + rnd() * 30;
    const c = greens[(rnd() * 4) | 0];
    texFill(tex, tx - s, ty - s * 0.5, tx + s, ty + s * 0.4, c);
    texFill(tex, tx - s * 0.55, ty - s * 0.85, tx + s * 0.55, ty, c);
    texFill(tex, tx - 3, ty + s * 0.4, tx + 3, ty + s * 0.75, [86, 66, 46]);
  }
  // lawn light, and the near hedge at the bottom edge
  for (let k = 0; k < 26; k++) {
    const tx = rnd() * W, ty = 400 + rnd() * 92;
    texFill(tex, tx, ty, tx + 60 + rnd() * 120, ty + 8 + rnd() * 14, [128, 166, 94]);
  }
  texFill(tex, 0, H - 26, W, H, [50, 86, 42]);
  for (let k = 0; k < 60; k++) {
    const tx = rnd() * W;
    texFill(tex, tx, H - 34 - rnd() * 10, tx + 22 + rnd() * 30, H - 18, [62, 100, 50]);
  }
  return tex;
}

function walkerTexture(coat) {
  const tex = makeTex(48, 96);
  for (let y = 0; y < 96; y++) texFill(tex, 0, y, 48, y + 1, [92 - (y >> 3), 130 - (y >> 3), 68 - (y >> 4)]);
  texFill(tex, 17, 58, 22, 94, [36, 33, 30]);   // legs
  texFill(tex, 26, 58, 31, 94, [36, 33, 30]);
  texFill(tex, 14, 24, 34, 60, coat);           // the coat
  texFill(tex, 14, 24, 34, 28, [40, 36, 32]);   // collar
  texFill(tex, 18, 8, 30, 22, [44, 38, 33]);    // head
  return tex;
}

function cyclistTexture() {
  const tex = makeTex(96, 72);
  texFill(tex, 0, 0, 96, 48, [88, 128, 66]);
  texFill(tex, 0, 48, 96, 72, [198, 184, 150]); // the path under the wheels
  texFill(tex, 14, 50, 30, 66, [30, 30, 32]);   // wheels
  texFill(tex, 64, 50, 80, 66, [30, 30, 32]);
  texFill(tex, 22, 44, 74, 48, [44, 44, 48]);   // frame
  texFill(tex, 40, 26, 50, 46, [36, 33, 30]);   // legs
  texFill(tex, 30, 10, 58, 28, [40, 90, 160]);  // torso
  texFill(tex, 40, 0, 52, 10, [44, 38, 33]);    // head
  return tex;
}

function carTexture(body) {
  const tex = makeTex(128, 56);
  texFill(tex, 0, 0, 128, 56, [106, 102, 98]);   // street grey, the car's own band
  texFill(tex, 30, 6, 92, 20, body);             // cabin
  texFill(tex, 36, 9, 58, 17, [206, 224, 238]);  // windows
  texFill(tex, 64, 9, 86, 17, [206, 224, 238]);
  texFill(tex, 6, 18, 122, 44, body);            // body
  texFill(tex, 6, 18, 122, 22, [232, 236, 238]); // a glint along the top edge
  texFill(tex, 18, 40, 34, 54, [24, 24, 24]);    // wheels
  texFill(tex, 92, 40, 108, 54, [24, 24, 24]);
  return tex;
}

function birdTexture() {
  const tex = makeTex(64, 28);
  texFill(tex, 0, 0, 64, 28, [186, 206, 232]);
  texFill(tex, 10, 7, 28, 11, [42, 46, 54]);    // wings, a shallow gull
  texFill(tex, 36, 7, 54, 11, [42, 46, 54]);
  texFill(tex, 27, 11, 37, 16, [42, 46, 54]);   // body
  return tex;
}

function buildVista() {
  vistaTex = vistaTexture();
  const vb = addBox(boxes, 29.8, -12, -34, 30.3, 24, 54, 'vista', -1, [198, 208, 220]);
  vb.tex = vistaTex;
  vb.uMode = 'z';
  const mkLife = (kind, tex, x, y0, y1, half, zStart, speed, dir) => {
    const b = addBox(boxes, x - 0.15, y0, zStart - half, x + 0.15, y1, zStart + half, 'life', -1, [120, 120, 120]);
    b.tex = tex;
    b.uMode = dir > 0 ? 'z' : 'zflip';
    b.lifeKind = kind;
    vistaLife.push({ kind, box: b, half, zStart, speed, dir, baseY0: y0, baseY1: y1, phase: vistaLife.length * 1.7 });
  };
  mkLife('walker', walkerTexture([150, 60, 50]), 23.5, 0, 1.78, 0.26, -14, 0.55, 1);
  mkLife('walker', walkerTexture([50, 80, 140]), 24.6, 0, 1.74, 0.26, 30, 0.42, -1);
  mkLife('cyclist', cyclistTexture(), 21.5, 0, 1.5, 0.55, 8, 2.3, 1);
  mkLife('car', carTexture([158, 62, 50]), 27.4, 0, 1.15, 0.95, -20, 3.6, 1);
  mkLife('car', carTexture([58, 92, 148]), 28.4, 0, 1.15, 0.95, 22, 4.3, -1);
  mkLife('bird', birdTexture(), 27.0, 7.4, 8.0, 0.5, -6, 0.85, 1);
  mkLife('bird', birdTexture(), 28.2, 8.4, 9.05, 0.5, 18, 0.7, -1);
  updateVistaLife(Date.now());
  // the city's clock is its own: a gentle timer moves
  // the scenery — the same wall clock the machines
  // answer to — and nothing else in the room reads it.
  if (typeof setInterval !== 'undefined') {
    setInterval(() => updateVistaLife(Date.now()), 120);
  }
}

const LIFE_Z_MIN = -27, LIFE_Z_MAX = 47;

function updateVistaLife(nowMs) {
  const t = nowMs / 1000;
  const span = LIFE_Z_MAX - LIFE_Z_MIN;
  for (const L of vistaLife) {
    let z = (L.zStart + L.dir * L.speed * t - LIFE_Z_MIN) % span;
    if (z < 0) z += span;
    z += LIFE_Z_MIN;
    L.box.z0 = z - L.half;
    L.box.z1 = z + L.half;
    if (L.kind === 'bird') {
      const bob = Math.sin(t * 1.7 + L.phase) * 0.35;
      L.box.y0 = L.baseY0 + bob;
      L.box.y1 = L.baseY1 + bob;
    }
  }
}

// Daylight's share of the baked light: a warm ambient
// everywhere the sun reaches, plus a sun pool thrown
// west from each glass bay, raking toward the door
// end of the room as it travels.
function daylightAt(x, z) {
  let r = 0.34, g = 0.335, b = 0.305;
  for (const [bz0, bz1] of DAY_BAYS) {
    const west = 9.9 - x; // metres west of the glass line
    if (west < -0.3 || west > 9.5) continue;
    const shear = Math.max(0, west) * 0.16;
    const dzf = Math.min(z - (bz0 - shear), (bz1 - shear) - z);
    if (dzf < -0.6) continue;
    const feather = Math.min(1, (dzf + 0.6) / 1.2);
    const fall = Math.max(0, 1 - Math.max(0, west) / 9.5);
    const v = 1.15 * fall * feather;
    r += v; g += v * 0.92; b += v * 0.76;
  }
  return [r, g, b];
}

function detectGuest() {
  try {
    const q = new URLSearchParams(location.search).get('guest');
    if (q) return q;
  } catch (e) {}
  try {
    const s = localStorage.getItem('ultima-guest');
    if (s) return s;
  } catch (e) {}
  return 'guest';
}

function applyGuest(name) {
  const raw = String(name || 'guest');
  wing.guest = raw;
  wing.guestName = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  const key = Object.keys(unlocks).find((k) => k.toLowerCase() === raw.toLowerCase());
  wing.unlocked = !!(key && unlocks[key].opens === 'library-wing');
  wing.doorOpen = wing.unlocked;
  wing.lightsOn = wing.unlocked;
  if (wing.unlocked) {
    statusEl.textContent = 'The lab is open: ' + stations.length +
      ' workstations. Welcome, ' + wing.guestName + ' — the library wing is open.';
  }
}

// --- movement: where a visitor may stand -----------------------------------

function posAllowed(nx, nz) {
  for (const st of stations) {
    if (Math.abs(nx - st.cx) < 1.05 && Math.abs(nz - st.cz) < 0.75) return false;
  }
  if (nx > 12.3 && nx < 14.1 && nz > 8.6 && nz < 9.8) return false; // the wing's desk
  if (nx > -9.4 && nx < 9.4 && nz > -3.9 && nz < 18.9) return true; // the lab floor
  if (wing.doorOpen && nx > 10.3 && nx < 15.0 && nz > 5.85 && nz < 10.95) return true; // the wing floor, while it is open
  if (wing.doorOpen && nx >= 9.4 && nx <= 10.3 && nz > 7.85 && nz < 8.55) return true; // the doorway
  return false;
}

// ---------------------------------------------------------------------------
// The 1978 calculator — a working object on the side
// table by the door. Room-local state, no box server:
// a second kind of attended device. Its face — display
// and key grid — is one drawn surface; the display
// glows in the 1977a orange, because monoglow is
// physics here.

const calc = { disp: '0', acc: null, op: null, fresh: true };

function calcDisplay() { return calc.disp; }

function drawCalcTexture() {
  if (!calcTex) return;
  const tex = calcTex;
  // body: warm gray, darker toward the base
  for (let y = 0; y < 256; y++) {
    const t = y / 255;
    texFill(tex, 0, y, 256, y + 1, [172 - 34 * t, 160 - 32 * t, 140 - 30 * t]);
  }
  texFill(tex, 0, 0, 256, 64, [148, 136, 116]);
  // the display window: near-black glass, orange digits
  texFill(tex, 16, 14, 240, 54, [12, 7, 3]);
  texFill(tex, 16, 14, 240, 17, [40, 24, 10]);
  const s = calc.disp;
  texText(tex, 236 - s.length * 21, 24, s, 3, [255, 150, 50]);
  // the key grid
  const rows = [
    ['7', '8', '9', '/'],
    ['4', '5', '6', '*'],
    ['1', '2', '3', '-'],
    ['0', '.', 'C', '+'],
  ];
  const opCol = [200, 120, 50], keyCol = [198, 190, 174], cCol = [178, 62, 50];
  rows.forEach((row, r) => {
    row.forEach((label, c) => {
      const x = 16 + c * 58, y = 70 + r * 35;
      const col = label === 'C' ? cCol : (c === 3 ? opCol : keyCol);
      texFill(tex, x, y, x + 50, y + 30, col);
      texFill(tex, x, y, x + 50, y + 3, [240, 236, 226]);
      texText(tex, x + 16, y + 5, label, 3, [30, 26, 22]);
    });
  });
  texFill(tex, 16, 212, 240, 244, [220, 140, 60]);
  texFill(tex, 16, 212, 240, 215, [246, 200, 140]);
  texText(tex, 118, 218, '=', 3, [30, 26, 22]);
}

function buildCalculator() {
  calcTex = makeTex(256, 256);
  drawCalcTexture();
  const b = addBox(boxes, 2.36, 0.56, -3.28, 2.74, 0.86, -2.94, 'calc', -1, [172, 160, 140]);
  b.tex = calcTex;
  b.uMode = 'xflip';
}

function fmtNum(n) {
  if (typeof n !== 'number' || isNaN(n) || !isFinite(n)) return 'ERROR';
  let s = String(Math.round(n * 1e10) / 1e10);
  if (s.length > 8) s = String(parseFloat(n.toPrecision(6)));
  if (s.length > 8) s = n.toExponential(1).replace('e+', 'E').replace('e', 'E');
  return s;
}

function applyOp(a, o, b) {
  return o === '+' ? a + b : o === '-' ? a - b : o === '*' ? a * b : (b === 0 ? NaN : a / b);
}

function calcShow(s) { calc.disp = s; drawCalcTexture(); }

function calcDigit(d) {
  if (calc.fresh || calc.disp === 'ERROR') { calc.disp = d; calc.fresh = false; }
  else if (calc.disp.replace(/[-.]/g, '').length < 8) calc.disp += d;
  drawCalcTexture();
}

function calcDot() {
  if (calc.fresh || calc.disp === 'ERROR') { calc.disp = '0.'; calc.fresh = false; }
  else if (!calc.disp.includes('.')) calc.disp += '.';
  drawCalcTexture();
}

function calcOpKey(o) {
  const v = parseFloat(calc.disp);
  if (calc.acc === null) {
    calc.acc = isNaN(v) ? 0 : v;
  } else if (!calc.fresh && calc.op) {
    const r = fmtNum(applyOp(calc.acc, calc.op, v));
    if (r === 'ERROR') { calc.acc = null; calc.op = null; calc.fresh = true; calcShow('ERROR'); return; }
    calc.acc = parseFloat(r);
  }
  calc.op = o;
  calc.fresh = true;
  calcShow(fmtNum(calc.acc));
}

function calcEquals() {
  if (calc.acc === null || !calc.op) return;
  const r = fmtNum(applyOp(calc.acc, calc.op, parseFloat(calc.disp)));
  calc.acc = null; calc.op = null; calc.fresh = true;
  calcShow(r);
}

function calcClear() {
  calc.acc = null; calc.op = null; calc.fresh = true;
  calcShow('0');
}

function handleCalcKey(e) {
  const k = e.key || '';
  if (/^[0-9]$/.test(k)) { calcDigit(k); return true; }
  if (k === '.') { calcDot(); return true; }
  if (k === '+' || k === '-' || k === '*' || k === '/') { calcOpKey(k); return true; }
  if (k === '=' || k === 'Enter' || e.code === 'Enter') { calcEquals(); return true; }
  if (k === 'c' || k === 'C') { calcClear(); return true; }
  if (e.code === 'Backspace') {
    if (!calc.fresh && calc.disp !== 'ERROR') {
      calc.disp = calc.disp.length > 1 ? calc.disp.slice(0, -1) : '0';
      drawCalcTexture();
    }
    return true;
  }
  return false;
}

function calcAttended() {
  const hit = castRay(Math.sin(cam.yaw), Math.cos(cam.yaw), 3.4);
  if (hit && hit.box.type === 'calc') return true;
  return Math.hypot(cam.x - 2.55, cam.z + 3.11) < 1.9;
}

// ---------------------------------------------------------------------------
// station state + transport

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// --- serving mode: where the boxes are reached from -----
//
// Two serving modes, chosen by the origin this page
// was served from:
//
// - The public origin (https://reboot.phext.io): box
//   traffic goes to the same-origin reverse-proxy path
//   in the hosting table (/box/<node>/); the proxy
//   routes there are gated on a phext.tech SSO session
//   (Mirror Will's proxy deploy). Unauthenticated box
//   calls answer 401/403, and the Room bounces the
//   visitor through sign-in — see noteBoxAuthFailure.
// - Any other origin (the hub door, a tailnet or local
//   address): the boxes are reached directly at their
//   tailnet addresses, exactly as before. No SSO, no
//   bounce — the tailnet is the lab's own LAN.

const PUBLIC_ORIGIN = 'https://reboot.phext.io';

function locField(name) {
  try { return location[name]; } catch (e) { return undefined; }
}

const PUBLIC_MODE = (() => {
  const o = locField('origin');
  if (o) return o === PUBLIC_ORIGIN;
  return locField('protocol') + '//' + locField('host') === PUBLIC_ORIGIN;
})();

// --- the phext.tech SSO bounce ---------------------------
//
// The house pattern, from the one SSO-gated site the
// estate already runs (wbic16/awsbox @ 1ca584e:
// deploy/ravel/README.md, deploy/ravel/ravel_sso_gate.py,
// nginx/etc/nginx/sites-available/ravel.phext.io; the
// consumer of record is Mirror Will's atw/sso.py, the
// provider of record phext-lattice src/oauth.rs):
//
// - The browser enters sign-in at the site's own
//     GET /api/auth/login?return=<local path>
//   and the site's gate 302s onward to
//     https://phext.tech/api/auth/sso/<audience>?return=<path>
// - The provider returns a 120-second single-use HMAC
//   assertion to /api/auth/callback (that callback
//   path is hardcoded for all audiences); the gate
//   verifies signature/audience/expiry/jti, burns the
//   jti, and seals its OWN session cookie — host-only,
//   HttpOnly, Secure, SameSite=Lax, 14 days — under a
//   separate consumer secret. The cookie is the gate's;
//   this page never reads or writes it.
// - Return paths are local paths only (the gate's
//   validate_return_path: single leading slash, no
//   scheme/host, else "/"). The Room's return path is
//   its own path + query, so ?guest= survives the
//   round trip.
// - Behind nginx auth_request, an unauthenticated box
//   call answers 401 (403 is treated the same here).
//
// The bounce fires once. A stamp in sessionStorage —
// which survives the redirect round trip in the tab —
// tells a later load "we already went": if box calls
// still answer 401/403 after the return, the Room does
// not bounce again. The stations stay dark and the
// HUD says why. No loops, ever.

const SSO_LOGIN_PATH = '/api/auth/login';
const SSO_STAMP_KEY = 'ultima-sso-bounce';
const SSO_STAMP_WINDOW = 30 * 60 * 1000;
let ssoBounced = false;
let ssoRefused = false;
let ssoLine = '';

function ssoStampAge() {
  try {
    const t = Number(sessionStorage.getItem(SSO_STAMP_KEY) || 0);
    return t ? Date.now() - t : Infinity;
  } catch (e) { return Infinity; }
}
const SSO_CAME_BACK = ssoStampAge() < SSO_STAMP_WINDOW;

function roomReturnPath() {
  const p = (locField('pathname') || '/room.html') + (locField('search') || '');
  return p.startsWith('/') && !p.startsWith('//') ? p : '/room.html';
}

function noteBoxAuthFailure(st, status) {
  if (!PUBLIC_MODE) return;
  if (status !== 401 && status !== 403) return;
  if (ssoBounced) return; // already leaving for sign-in
  if (SSO_CAME_BACK) {
    // We already went to phext.tech and came back, and
    // the gate still refuses: no second bounce.
    if (!ssoRefused) {
      ssoRefused = true;
      ssoLine = 'Sign-in via phext.tech did not admit this room — the machines stay dark from here. The gate may still be arming; come back shortly.';
      statusEl.textContent = ssoLine;
    }
    return;
  }
  ssoBounced = true;
  try { sessionStorage.setItem(SSO_STAMP_KEY, String(Date.now())); } catch (e) {}
  ssoLine = 'The machines answer to signed-in guests — signing you in via phext.tech…';
  statusEl.textContent = ssoLine;
  try {
    location.href = SSO_LOGIN_PATH + '?return=' + encodeURIComponent(roomReturnPath());
  } catch (e) {}
}

function stationBase(st) {
  if (PUBLIC_MODE) return st.proxy || ('/box/' + st.node);
  return 'http://' + st.hostIp + ':' + st.port;
}

function stationWsUrl(st) {
  if (PUBLIC_MODE) {
    const proto = locField('protocol') === 'https:' ? 'wss://' : 'ws://';
    return proto + locField('host') + (st.proxy || ('/box/' + st.node)) + '/ws';
  }
  return 'ws://' + st.hostIp + ':' + st.port + '/ws';
}

function connectStation(st) {
  if (st.transport === 'local') return; // the LocalBox owns this station now
  st.fb = {};            // machine -> Uint8Array
  st.phos = new Float32Array(FB_LEN);
  st.view = 0;
  st.excitation = 0;
  st.state = null;
  st.reachable = false;
  if (typeof WebSocket !== 'undefined') {
    try {
      const ws = new WebSocket(stationWsUrl(st));
      st.ws = ws;
      ws.onopen = () => { st.reachable = true; };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.t === 'state') {
            st.state = msg.s;
            st.reachable = true;
          } else if (msg.t === 'fb') {
            st.fb[msg.m] = b64ToBytes(msg.b64);
            if (msg.m === st.view) noteFb(st);
          }
        } catch (e) { /* a bad frame never breaks the room */ }
      };
      ws.onclose = () => {
        st.reachable = false;
        setTimeout(() => { if (!st.dead) connectStationSoft(st); }, 5000);
      };
      ws.onerror = () => { try { ws.close(); } catch (e) {} };
    } catch (e) { /* fall through to polling */ }
  }
  pollStation(st);
}

function connectStationSoft(st) {
  // reconnect attempt without resetting the phosphor
  const keep = { fb: st.fb, phos: st.phos, view: st.view, state: st.state, excitation: st.excitation };
  connectStation(st);
  st.fb = keep.fb; st.phos = keep.phos; st.view = keep.view; st.state = keep.state; st.excitation = keep.excitation;
}

function noteFb(st) {
  const fb = st.fb[st.view];
  if (!fb) return;
  let sum = 0;
  for (let i = 0; i < FB_LEN; i++) sum += fb[i];
  st.excitation = sum / (FB_LEN * 255);
}

async function pollStation(st) {
  // HTTP fallback / heartbeat: state every 2 s; the
  // viewed framebuffer too when no WS is feeding it.
  for (;;) {
    if (st.transport === 'local') return; // the LocalBox publishes this station's state
    try {
      const r = await fetch(stationBase(st) + '/api/state');
      if (st.transport === 'local') return;
      noteBoxAuthFailure(st, r.status);
      if (r.ok) {
        st.state = await r.json();
        if (st.transport === 'local') return;
        st.reachable = true;
        if (!st.ws || st.ws.readyState !== 1) {
          const fr = await fetch(stationBase(st) + '/api/fb64/' + st.view);
          if (st.transport === 'local') return;
          noteBoxAuthFailure(st, fr.status);
          if (fr.ok) {
            st.fb[st.view] = b64ToBytes(await fr.text());
            noteFb(st);
          }
        }
      } else {
        st.reachable = false;
      }
    } catch (e) {
      st.reachable = false;
    }
    await new Promise((res) => setTimeout(res, 2000));
  }
}

function toggleInteractable(st, field) {
  // One path for every interactable. The desk lamp is Room
  // furniture — its state lives here, not on the box
  // server; the four plugs and switches are the server's.
  if (field === 'lamp') { st.lamp = !st.lamp; return; }
  togglePhysical(st, field);
}

async function togglePhysical(st, field) {
  if (st.transport === 'local') {
    if (st.local) st.local.toggle(field);
    return;
  }
  try {
    if (st.ws && st.ws.readyState === 1) {
      st.ws.send(JSON.stringify({ t: 'phys', f: field }));
    }
    const r = await fetch(stationBase(st) + '/api/physical', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ field }),
    });
    noteBoxAuthFailure(st, r.status);
    if (r.ok) st.state = await r.json();
  } catch (e) { /* dark station: the plug simply doesn't answer */ }
}

async function sendKey(st, byte) {
  if (st.transport === 'local') {
    if (st.local) st.local.key(byte);
    return;
  }
  try {
    if (st.ws && st.ws.readyState === 1) {
      st.ws.send(JSON.stringify({ t: 'key', m: st.view, b: byte }));
      return;
    }
    const r = await fetch(stationBase(st) + '/api/key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ machine: st.view, byte }),
    });
    noteBoxAuthFailure(st, r.status);
  } catch (e) {}
}

// ---------------------------------------------------------------------------
// Room v5 SPIKE — the LocalBox: the box contract,
// honoured by the shipping WASM in this tab.
//
// With ?local=1, the station you are standing at (the
// attended station) binds to a LocalBox instead of
// its node box. The LocalBox implements the box
// server's physical semantics faithfully (bux
// src/bin/boxserver.rs):
//
//   powered    = power_cable && box_switch
//   screen_lit = powered && video_cable && monitor_switch
//
// Machines run only while powered; on the rising
// edge of powered, the launch disk boots on machine
// 0; on power loss the cycles freeze — the WASM box
// holds its RAM in the tab, so a re-power resumes
// the same box, but a page reload is a cold boot
// (the WASM ABI exports no state in or out).
//
// The state it publishes is the server's shape,
// field for field, with two honest tells: sq reads
// "local" and stream_records is 0 — because the
// one-writer rule (LOCAL-WASM-EXPLORATION.md §2)
// binds here, in code: a local machine NEVER writes
// to a station's phext and never writes to its box
// server. It is a guest instrument; its state is
// ephemeral and dies with the tab. Binding is
// sticky: the first station you stand at is the
// local one for the visit. No other station's
// binding changes, and without ?local=1 nothing in
// this section ever runs.
//
// The machine runs on its own clock (Will's rule,
// 2026-12-08): a timer driver advances it by the
// wall time actually elapsed, at its rated speed,
// into the station's framebuffer — the latest frame
// only. The render loop never steps it; it samples
// the newest published frame whenever it paints, at
// whatever rate it paints, and re-paints the last
// frame when no new one exists. A stalled tab drops
// machine time (bounded catch-up), never queues it.

const LOCAL_MODE = (() => {
  try { return new URLSearchParams(locField('search') || '').get('local') === '1'; }
  catch (e) { return false; }
})();

const LOCAL_VARIANTS = {
  upgraded: { file: 'bux.wasm', machines: 8 },       // S1982
  quad: { file: 'bux-s1979.wasm', machines: 4 },     // S1979
};

let localBoundIdx = -1;

class LocalBox {
  constructor(st) {
    this.st = st;
    const spec = LOCAL_VARIANTS[st.variant] || LOCAL_VARIANTS.upgraded;
    this.file = spec.file;
    this.machines = spec.machines;
    this.physical = { power_cable: false, video_cable: false, box_switch: false, monitor_switch: false };
    this.ex = null;
    this.diskBytes = null;
    this.ready = false;
    this.failed = false;
    this.booted = false;
    this._bootPending = false;
    // The decoupled driver: a timer, never the paint
    // loop. framesRun counts every emulator frame the
    // driver has run — the gate reads it to prove the
    // paint loop ran none.
    this._driver = null;
    this._lastStep = 0;
    this._accMs = 0;
    this.framesRun = 0;
    this.publish();
  }

  poweredNow() { return this.physical.power_cable && this.physical.box_switch; }

  publish(cycles) {
    const p = this.physical;
    const powered = this.poweredNow();
    this.st.state = {
      physical: {
        power_cable: p.power_cable, video_cable: p.video_cable,
        box_switch: p.box_switch, monitor_switch: p.monitor_switch,
      },
      powered,
      screen_lit: powered && p.video_cable && p.monitor_switch,
      cycles: cycles || (this.st.state && this.st.state.cycles) || new Array(this.machines).fill(0),
      machines: this.machines,
      restored: false,
      sq: 'local',
      stream_records: 0,
    };
  }

  async attach() {
    try {
      const [wasmR, diskR] = await Promise.all([fetch(this.file), fetch('launch-disk.img')]);
      if (!wasmR.ok) throw new Error('fetch ' + this.file + ': HTTP ' + wasmR.status);
      if (!diskR.ok) throw new Error('fetch launch-disk.img: HTTP ' + diskR.status);
      const wasmBuf = await wasmR.arrayBuffer();
      const diskBuf = await diskR.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(wasmBuf, {});
      this.ex = instance.exports;
      this.ex.ultima_boot();
      this.ex.ultima_set_focus(0);
      this.diskBytes = new Uint8Array(diskBuf);
      this.ready = true;
      if (this._bootPending && this.poweredNow()) {
        this._bootPending = false;
        this.bootDisk();
      }
      this._syncDriver();
      this.refresh();
      this.publish();
    } catch (e) {
      this.failed = true; // a local box that cannot start leaves the station dark, honestly
    }
  }

  bootDisk() {
    const ex = this.ex;
    const disk = this.diskBytes;
    const ptr = ex.ultima_disk_stage_ptr(disk.length);
    new Uint8Array(ex.memory.buffer, ptr, disk.length).set(disk);
    if (ex.ultima_disk_commit(0) !== 0) return;
    if (ex.ultima_boot_disk(0) !== 0) return;
    this.booted = true;
    this.refresh();
  }

  toggle(field) {
    const was = this.poweredNow();
    this.physical[field] = !this.physical[field];
    const now = this.poweredNow();
    if (now && !was && !this.booted) {
      if (this.ready) this.bootDisk();
      else this._bootPending = true;
    }
    this._syncDriver();
    this.publish();
  }

  key(byte) {
    if (!this.ready) return;
    this.ex.ultima_set_focus(this.st.view);
    this.ex.ultima_key(byte);
  }

  // The ONLY call site of the emulator step in this
  // class. If a frame of machine time runs, it runs
  // from the driver below — never from a paint.
  _runFrame() {
    this.ex.ultima_run_frame();
    this.framesRun++;
  }

  // One driver tick: pay out the machine time the
  // wall clock says is owed, in whole 1/60 s frames
  // (the WASM ABI's quantum), then publish the latest
  // frame. Catch-up is capped at 6 frames per tick:
  // after a longer stall the box resyncs to wall
  // clock and the missed time is dropped, the way a
  // stalled visualizer drops frames — no backlog.
  _drive() {
    if (!this.ready || !this.poweredNow()) return;
    const now = Date.now();
    this._accMs += now - this._lastStep;
    this._lastStep = now;
    const FRAME_MS = 1000 / 60;
    let n = Math.floor(this._accMs / FRAME_MS);
    if (n > 6) { n = 6; this._accMs = 0; }
    else this._accMs -= n * FRAME_MS;
    if (n <= 0) return;
    for (let i = 0; i < n; i++) this._runFrame();
    this.refresh();
  }

  // The driver lives exactly while the box is powered
  // and ready: an unpowered box costs ~0 CPU (no timer
  // at all), and power-on starts its clock from now —
  // never a catch-up burst for the time it was off.
  _syncDriver() {
    if (this.ready && this.poweredNow() && !this._driver) {
      this._lastStep = Date.now();
      this._accMs = 0;
      this._driver = setInterval(() => this._drive(), 10);
      // The driver must not pin its host's lifetime:
      // in node (the gates) an unref'd timer lets the
      // process exit when its work is done.
      if (typeof this._driver === 'object' && this._driver.unref) this._driver.unref();
    } else if (!this.poweredNow() && this._driver) {
      clearInterval(this._driver);
      this._driver = null;
    }
  }

  refresh() {
    if (!this.ready) return;
    const ex = this.ex;
    for (let m = 0; m < this.machines; m++) {
      const ptr = ex.ultima_fb_ptr(m);
      if (ptr) this.st.fb[m] = new Uint8Array(ex.memory.buffer, ptr, FB_LEN);
    }
    const cycles = [];
    for (let m = 0; m < this.machines; m++) cycles.push(Number(ex.ultima_cycles(m)));
    this.publish(cycles);
    noteFb(this.st);
  }
}

function bindLocal(st) {
  localBoundIdx = st.idx;
  st.transport = 'local';
  // Silence the node transport for this station: the
  // poll loop exits on its next turn, the socket is
  // closed and barred from reconnecting (st.dead),
  // and no toggle or key for this station reaches
  // the wire again — togglePhysical and sendKey
  // branch to the LocalBox first.
  st.dead = true;
  if (st.ws) { try { st.ws.close(); } catch (e) {} st.ws = null; }
  st.reachable = true; // the box is here, in the tab
  st.local = new LocalBox(st);
  st.local.attach();
}

function maybeBindLocal() {
  if (!LOCAL_MODE || localBoundIdx >= 0) return;
  const st = attendedStation();
  if (st) bindLocal(st);
}

// ---------------------------------------------------------------------------
// interaction

function centerTarget() {
  const dx = Math.sin(cam.yaw), dz = Math.cos(cam.yaw);
  // The interactables sit ON larger furniture — a cable end
  // on the desk, the lamp head above it — and the flat
  // caster's XZ slab test always reports the furniture
  // first. So the interactable path takes the nearest
  // interactable the center ray passes through, within
  // reach (2.8 m), whatever furniture shares its footprint.
  let best = null;
  for (const b of interactables) {
    let tmin = 0, tmax = 2.8;
    if (Math.abs(dx) < 1e-9) {
      if (cam.x < b.x0 || cam.x > b.x1) continue;
    } else {
      let t1 = (b.x0 - cam.x) / dx, t2 = (b.x1 - cam.x) / dx;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dz) < 1e-9) {
      if (cam.z < b.z0 || cam.z > b.z1) continue;
    } else {
      let t1 = (b.z0 - cam.z) / dz, t2 = (b.z1 - cam.z) / dz;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (!best || tmin < best.t) {
      best = { t: tmin, box: b, x: cam.x + dx * tmin, z: cam.z + dz * tmin };
    }
  }
  return best;
}

const FIELD_LABEL = {
  power_cable: 'power cable',
  video_cable: 'video cable',
  box_switch: 'box power switch',
  monitor_switch: 'monitor switch',
  lamp: 'desk lamp',
};

function attendedStation() {
  let best = null, bestD = 2.6;
  for (const st of stations) {
    const d = Math.hypot(st.cx - cam.x, st.cz - cam.z);
    if (d < bestD) { bestD = d; best = st; }
  }
  return best;
}

function updatePrompt() {
  const hit = centerTarget();
  if (hit) {
    const st = stations[hit.box.station];
    if (hit.box.field === 'lamp') {
      promptEl.innerHTML = '<b>' + st.node + '</b> &middot; desk lamp is ' + (st.lamp ? 'ON' : 'OFF') +
        ' &mdash; press <b>E</b> to turn it ' + (st.lamp ? 'off' : 'on');
      return hit;
    }
    const on = st.state && st.state.physical[hit.box.field];
    promptEl.innerHTML = '<b>' + st.node + '</b>' + (st.transport === 'local' ? ' &middot; local guest' : '') + ' &middot; ' + FIELD_LABEL[hit.box.field] +
      ' is ' + (on ? 'ON' : 'OFF') + ' &mdash; press <b>E</b> to ' + (on ? 'disconnect' : 'connect');
    return hit;
  }
  if (wing.unlocked && !wing.welcomed && cam.x > 10.3) {
    wing.welcomed = true;
    promptEl.innerHTML = 'Welcome, ' + wing.guestName + ' &mdash; the library wing is yours.';
    return null;
  }
  const sight = castRay(Math.sin(cam.yaw), Math.cos(cam.yaw), 60);
  if (sight) {
    const b = sight.box;
    if (b.type === 'door') {
      promptEl.innerHTML = wing.doorOpen
        ? 'The library wing &mdash; open.'
        : 'The library wing &mdash; it opens for Grady.';
      return null;
    }
    if (b.type === 'calc') {
      promptEl.innerHTML = '<b>1978 calculator</b> &middot; display reads <b>' + calcDisplay() +
        '</b> &mdash; type digits, + - * /, Enter for =, C to clear';
      return null;
    }
    if (b.type === 'book' && b.lib !== undefined && b.lib !== null) {
      const e = libraryBooks[b.lib];
      promptEl.innerHTML = '<b>' + e.title + '</b>' + (e.author ? ' &mdash; ' + e.author : '') + ' &middot; the library';
      return null;
    }
    if (b.type === 'vista') {
      promptEl.innerHTML = 'The park, through the lab windows &mdash; the city going about its business.';
      return null;
    }
    if (b.type === 'life') {
      promptEl.innerHTML = '<b>' + (LIFE_PROMPT[b.lifeKind] || 'City life') + '</b> &middot; outside the windows';
      return null;
    }
    if (b.type === 'board') {
      promptEl.innerHTML = '<b>The Library</b> &middot; Knuth &middot; Kurzweil &middot; Asimov &middot; the reading list';
      return null;
    }
    if (b.type === 'bookcase') {
      promptEl.innerHTML = '<b>The Library</b> &middot; aim at a spine to read its title';
      return null;
    }
  }
  const st = attendedStation();
  if (st) {
    promptEl.innerHTML = 'At <b>' + st.node + '</b>' + (st.transport === 'local' ? ' &middot; local guest' : '') + ' &middot; screen ' + (st.view + 1) +
      (st.state && st.state.powered ? ' &middot; running, ' + (st.state.cycles[st.view] || 0).toLocaleString() + ' cycles' : ' &middot; dark');
  } else {
    promptEl.textContent = '';
  }
  return null;
}

// ---------------------------------------------------------------------------
// rendering

function shade(color, f) {
  return [Math.min(255, color[0] * f), Math.min(255, color[1] * f), Math.min(255, color[2] * f)];
}

function render(dt) {
  // phosphor decay / excitation
  const decayF = Math.pow(DECAY, dt / 16.7);
  for (const st of stations) {
    const fb = st.fb[st.view];
    const lit = st.state && st.state.screen_lit;
    if (!fb && !st.phos.some((v) => v > 0.5)) continue;
    for (let i = 0; i < FB_LEN; i++) {
      const target = lit && fb ? fb[i] : 0;
      const d = st.phos[i] * decayF;
      st.phos[i] = target > d ? target : d;
    }
  }

  const data = img.data;
  const horizon = VH / 2;
  for (let cx = 0; cx < VW; cx++) {
    const rel = Math.atan((cx - VW / 2) / PROJ);
    const ang = cam.yaw + rel;
    const dx = Math.sin(ang), dz = Math.cos(ang);
    const hit = castRay(dx, dz, 60);
    const cosF = Math.cos(rel);
    let ceilTo = horizon, floorFrom = horizon;
    if (hit) {
      const t = hit.t * cosF;
      const yTop = horizon - (hit.box.y1 - CAM_H) * PROJ / t;
      const yBot = horizon - (hit.box.y0 - CAM_H) * PROJ / t;
      const fog = 1 / (1 + t * 0.055);
      const faceF = hit.axis === 0 ? 0.72 : 1.0;
      const target = centerTargetCache && centerTargetCache.box === hit.box;
      const L = lightAt(hit.x, hit.z);
      for (let y = 0; y < VH; y++) {
        const o = (y * VW + cx) * 4;
        if (y < yTop) {
          // the ceiling answers the room's light too:
          // under v6 daylight it is a lit surface, not
          // the dark void of the v1 constant
          data[o] = 8 + L[0] * 16; data[o + 1] = 7 + L[1] * 14; data[o + 2] = 5 + L[2] * 10; data[o + 3] = 255;
        } else if (y <= yBot) {
          if (hit.box.type === 'screen') {
            const st = stations[hit.box.station];
            const u = Math.min(FB_W - 1, Math.max(0, ((hit.x - hit.box.x0) / (hit.box.x1 - hit.box.x0) * FB_W) | 0));
            const v = Math.min(FB_H - 1, Math.max(0, ((1 - (y - yTop) / Math.max(1, yBot - yTop)) * FB_H) | 0));
            const pv = st ? st.phos[v * FB_W + u] : 0;
            data[o] = pv; data[o + 1] = pv * 0.52; data[o + 2] = pv * 0.06; data[o + 3] = 255;
          } else if (hit.box.type === 'board' || hit.box.type === 'calc' || hit.box.type === 'vista' || hit.box.type === 'life') {
            // a drawn surface: sample the box's texture
            // the way the screens sample the framebuffer
            const tex = hit.box.tex;
            let frac;
            if (hit.box.uMode === 'z' || hit.box.uMode === 'zflip') {
              frac = (hit.z - hit.box.z0) / (hit.box.z1 - hit.box.z0);
            } else {
              frac = (hit.x - hit.box.x0) / (hit.box.x1 - hit.box.x0);
            }
            if (hit.box.uMode === 'xflip' || hit.box.uMode === 'zflip') frac = 1 - frac;
            const uu = Math.min(tex.w - 1, Math.max(0, (frac * tex.w) | 0));
            const vv = Math.min(tex.h - 1, Math.max(0, (((y - yTop) / Math.max(1, yBot - yTop)) * tex.h) | 0));
            const to = (vv * tex.w + uu) * 3;
            const f = (hit.box.type === 'vista' || hit.box.type === 'life') ? 0.7 + 0.3 * fog : 0.25 + 0.75 * fog;
            data[o] = tex.data[to] * f; data[o + 1] = tex.data[to + 1] * f; data[o + 2] = tex.data[to + 2] * f; data[o + 3] = 255;
          } else if (hit.box.type === 'wingfixture') {
            // the wing's lights burn only when the wing
            // has been opened for its guest
            const c = wing.lightsOn ? shade(hit.box.color, 0.3 + 0.7 * fog) : shade([30, 28, 26], fog);
            data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
          } else if (hit.box.type === 'fixture') {
            // emissive: ceiling panels and shelf strips burn
            // steady, independent of any machine
            const c = shade(hit.box.color, 0.3 + 0.7 * fog);
            data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
          } else if (hit.box.type === 'led') {
            const st = stations[hit.box.station];
            const c = stationLedLit(st) ? shade([90, 255, 130], 0.35 + 0.65 * fog) : [16, 20, 18];
            data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
          } else {
            let c = shade(hit.box.color, fog * faceF * (target ? 1.7 : 1));
            c = [
              Math.min(255, c[0] + hit.box.color[0] * L[0] * 0.7),
              Math.min(255, c[1] + hit.box.color[1] * L[1] * 0.7),
              Math.min(255, c[2] + hit.box.color[2] * L[2] * 0.7),
            ];
            if (hit.box.type === 'desk') {
              const st = stations[hit.box.station];
              if (st) {
                const g = st.excitation * 90 * fog;
                c = [c[0] + g, c[1] + g * 0.52, c[2] + g * 0.06];
              }
            }
            if (hit.box.type === 'plug') {
              const st = stations[hit.box.station];
              if (hit.box.field === 'lamp') {
                if (st && st.lamp) c = shade([255, 200, 115], (0.35 + 0.65 * fog) * (target ? 1.4 : 1));
              } else {
                const on = st && st.state && st.state.physical[hit.box.field];
                if (on) c = shade([90, 230, 120], fog * (target ? 1.7 : 1));
              }
            }
            data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
          }
        } else {
          // floor: checker by world position at this row's depth;
          // the center walkway carries a rug
          const p = y - horizon + 0.5;
          const dist = (CAM_H * PROJ) / p * 1.0;
          const wx = cam.x + dx * dist / cosF * cosF; // approx along-ray point
          const wz = cam.z + dz * dist / cosF * cosF;
          let fr, fg, fb2;
          if (wx > -1.9 && wx < 1.9 && wz > -3.6 && wz < 18.6) {
            const rc = ((Math.floor(wx * 2) + Math.floor(wz * 2)) & 1) ? 54 : 42;
            fr = rc; fg = rc * 0.4; fb2 = rc * 0.44;
          } else {
            const check = ((Math.floor(wx * 2) + Math.floor(wz * 2)) & 1) ? 16 : 11;
            fr = check; fg = check * 0.8; fb2 = check * 0.6;
          }
          const ff = 1 / (1 + dist * 0.10);
          const Lf = lightAt(wx, wz);
          data[o] = fr * ff * 0.55 + fr * Lf[0] * 1.9 + 4;
          data[o + 1] = fg * ff * 0.55 + fg * Lf[1] * 1.9 + 3;
          data[o + 2] = fb2 * ff * 0.55 + fb2 * Lf[2] * 1.9 + 2;
          data[o + 3] = 255;
        }
      }
      ceilTo = yTop; floorFrom = yBot;
      void ceilTo; void floorFrom;
    } else {
      for (let y = 0; y < VH; y++) {
        const o = (y * VW + cx) * 4;
        if (y < horizon) {
          data[o] = 5; data[o + 1] = 4; data[o + 2] = 3;
        } else {
          const p = y - horizon + 0.5;
          const dist = (CAM_H * PROJ) / p;
          const wx = cam.x + dx * dist / cosF * cosF;
          const wz = cam.z + dz * dist / cosF * cosF;
          const ff = 1 / (1 + dist * 0.10);
          const Lf = lightAt(wx, wz);
          data[o] = 14 * ff * 0.55 + 14 * Lf[0] * 1.65 + 4;
          data[o + 1] = 11 * ff * 0.55 + 11 * Lf[1] * 1.65 + 3;
          data[o + 2] = 8 * ff * 0.55 + 8 * Lf[2] * 1.65 + 2;
        }
        data[o + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

let centerTargetCache = null;
let lastFrame = Date.now();
function frame() {
  const now = Date.now();
  const dt = Math.min(100, now - lastFrame);
  lastFrame = now;
  // movement
  const step = 0.0032 * dt;
  const turn = 0.0026 * dt;
  const fwd = (keysDown['KeyW'] || keysDown['ArrowUp'] ? 1 : 0) - (keysDown['KeyS'] || keysDown['ArrowDown'] ? 1 : 0);
  const strafe = (keysDown['KeyD'] ? 1 : 0) - (keysDown['KeyA'] ? 1 : 0);
  if (keysDown['ArrowLeft']) cam.yaw -= turn;
  if (keysDown['ArrowRight']) cam.yaw += turn;
  if (fwd || strafe) {
    const sx = Math.sin(cam.yaw), sz = Math.cos(cam.yaw);
    const nx = cam.x + (sx * fwd + sz * strafe) * step;
    const nz = cam.z + (sz * fwd - sx * strafe) * step;
    if (posAllowed(nx, nz)) { cam.x = nx; cam.z = nz; }
  }
  if (doorBox) {
    doorT += ((wing.doorOpen ? 1 : 0) - doorT) * Math.min(1, dt / 220);
    if (Math.abs(doorT - (wing.doorOpen ? 1 : 0)) < 0.001) doorT = wing.doorOpen ? 1 : 0;
    doorBox.z0 = DOOR_Z0 + doorT * 1.35;
    doorBox.z1 = DOOR_Z1 + doorT * 1.35;
  }
  maybeBindLocal();
  // Sampling only: this loop paints the newest frame
  // each station has published (phosphor decay is
  // applied here, display-side). It never steps a
  // machine — node boxes run on their servers, the
  // local box on its own timer driver (Will's rule,
  // 2026-12-08: frames run async).
  centerTargetCache = centerTarget();
  if (lightSignature() !== lightSig) buildLightGrid();
  render(dt);
  updatePrompt();
  refreshList();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// station list overlay

const rowEls = [];
function buildList() {
  listEl.innerHTML = '';
  rowEls.length = 0;
  for (const st of stations) {
    const row = document.createElement('div');
    row.className = 'row';
    const dot = document.createElement('span');
    dot.className = 'dot';
    row.appendChild(dot);
    const name = document.createElement('span');
    name.textContent = st.node;
    row.appendChild(name);
    if (st.hostedBy !== st.node) {
      const host = document.createElement('span');
      host.className = 'host';
      host.textContent = 'via ' + st.hostedBy;
      row.appendChild(host);
    }
    const badge = document.createElement('span');
    badge.className = 'host';
    badge.textContent = '';
    row.appendChild(badge);
    st.badgeEl = badge;
    row.addEventListener('click', () => {
      cam.x = st.cx;
      cam.z = st.cz - 1.7;
      cam.yaw = 0;
    });
    listEl.appendChild(row);
    rowEls.push(row);
  }
}

let listTick = 0;
function refreshList() {
  if ((listTick++ & 31) !== 0) return;
  stations.forEach((st, i) => {
    const row = rowEls[i];
    if (!row) return;
    let cls = 'row';
    if (st.state && st.state.screen_lit) cls += ' lit';
    else if (st.state && st.state.powered) cls += ' on';
    row.className = cls;
    if (st.badgeEl) {
      const t = st.transport === 'local' ? '· local guest' : '';
      if (st.badgeEl.textContent !== t) st.badgeEl.textContent = t;
    }
  });
}

// ---------------------------------------------------------------------------
// input

document.addEventListener('keydown', (e) => {
  keysDown[e.code] = true;
  maybeBindLocal();
  const st = attendedStation();
  if (e.code === 'KeyE') {
    const hit = centerTarget();
    if (hit) toggleInteractable(stations[hit.box.station], hit.box.field);
    return;
  }
  if (calcAttended() && handleCalcKey(e)) return;
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
    if (st && st.state) {
      st.view = (st.view + (e.code === 'BracketRight' ? 1 : st.state.machines - 1)) % st.state.machines;
      st.phos = new Float32Array(FB_LEN);
      noteFb(st);
    }
    return;
  }
  if (st && st.state && st.state.powered && e.key && e.key.length === 1) {
    let b = e.key.toUpperCase().charCodeAt(0);
    sendKey(st, b);
  } else if (st && st.state && st.state.powered && e.code === 'Enter') {
    sendKey(st, 13);
  } else if (st && st.state && st.state.powered && e.code === 'Backspace') {
    sendKey(st, 127);
  }
});
document.addEventListener('keyup', (e) => { keysDown[e.code] = false; });

let dragging = false, lastMX = 0;
canvas.addEventListener('mousedown', (e) => {
  dragging = true;
  maybeBindLocal();
  lastMX = e.clientX || 0;
  const hit = centerTarget();
  if (hit) toggleInteractable(stations[hit.box.station], hit.box.field);
});
document.addEventListener('mouseup', () => { dragging = false; });
document.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  const x = e.clientX || 0;
  cam.yaw += (x - lastMX) * 0.005;
  lastMX = x;
});

// ---------------------------------------------------------------------------
// boot

async function boot() {
  try {
    const [rosterR, hostingR, booksR, unlocksR] = await Promise.all([
      fetch('lab-roster.json'), fetch('lab-hosting.json'), fetch('books.json'), fetch('unlocks.json'),
    ]);
    const roster = (await rosterR.json()).stations;
    const hosting = (await hostingR.json()).stations;
    const booksData = (await booksR.json()).books;
    unlocks = (await unlocksR.json()).unlocks || {};
    const hostBy = {};
    for (const h of hosting) hostBy[h.station] = h;
    stations = roster.map((r) => {
      const h = hostBy[r.station] || {};
      return {
        idx: r.station - 1,
        station: r.station,
        node: r.node,
        ip: r.ip,
        variant: r.variant,
        hostedBy: h.hosted_by || r.node,
        hostIp: h.host_ip || r.ip,
        port: h.port || 19770,
        proxy: h.proxy || ('/box/' + r.node),
        cx: 0, cz: 0, state: null, fb: {}, phos: new Float32Array(FB_LEN),
        view: 0, excitation: 0, reachable: false, ws: null, lamp: true,
        transport: 'node', local: null,
      };
    });
    buildRoom(roster, booksData);
    buildList();
    for (const st of stations) connectStation(st);
    statusEl.textContent = 'The lab is open: ' + stations.length + ' workstations. Every plug and switch is live — the boxes own the truth.';
    applyGuest(detectGuest());
    globalThis.__room = {
      stations, cam, fixtures, lightAt, boxes, interactables, castRay,
      transport: {
        publicMode: PUBLIC_MODE, localMode: LOCAL_MODE, baseFor: stationBase, wsFor: stationWsUrl,
        sso: () => ({ bounced: ssoBounced, refused: ssoRefused, line: ssoLine }),
      },
      library: { books: libraryBooks },
      vista: { tex: () => vistaTex, life: vistaLife, update: updateVistaLife, bays: DAY_BAYS },
      wing, setGuest: applyGuest, canEnter: posAllowed,
      calculator: { display: calcDisplay },
    };
    requestAnimationFrame(frame);
  } catch (err) {
    statusEl.textContent = 'The roster did not load: ' + err.message;
  }
}

boot();
