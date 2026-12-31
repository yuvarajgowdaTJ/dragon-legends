import * as THREE from 'three';
import { PALACE, palaceRoomAt } from '../world/palace-core.js';
import {
  slotById, assignPerches, sanctuaryDisplay, releaseFromStable,
  assignToStable, setStableSelected, dragonKind, dragonElement,
  dragonHealth, slotWorld, ZEPHYRA_ID,
} from './stable-core.js';
import { createDragonModel } from './model.js';
import { createAnimator } from './brain.js';
import { createBabyDragon } from './baby.js';
import { legendaryById, createLegendaryModel, createLegendaryAnimator, dragonXpForLevel } from './legendary.js';
import { rarityByName } from './rarity.js';

// V9 Stage 3 — Dragon Sanctuary stable. Owned dragons rest physically in
// the sanctuary room on auto-assigned nests/perches with nameplates;
// approach one and press G for its panel (select / rename / level / XP /
// health / element / rarity / make active / release from sanctuary).
//
// No-duplication rule: the active companion is embodied in the world
// beside the player (and Zephyra is embodied as the adult-dragon slot
// while a baby is active), so those perches show a nameplate marker
// instead of a second body. Switching active swaps which body is
// embodied; records are never created, copied or deleted here.
// "Release" releases a dragon from its sanctuary perch only — it stays
// in the collection with all progression and can be assigned back.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';');
const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

export function createSanctuary(scene, { eggs, hud, riding = null, colliders = [] }) {
  const group = new THREE.Group();
  group.name = 'dragon-sanctuary-stable';
  scene.add(group);

  const prompt = document.createElement('div');
  prompt.className = 'box'; prompt.id = 'stableprompt'; prompt.hidden = true;
  document.body.append(prompt);
  const panel = document.createElement('div');
  panel.className = 'box'; panel.id = 'stablepanel'; panel.hidden = true;
  document.body.append(panel);

  // Per-dragon display cache: model built once, hidden when the dragon
  // is embodied elsewhere / unassigned — never a second live copy.
  const displays = new Map();
  let assignments = {}, unassigned = [], capacity = { adult: 0, baby: 0, total: 0 };
  let collection = [], displayedIds = [], markerIds = [];
  let selectedId = eggs.state.stable?.selectedId || null;
  let nearId = null, lastPlayer = null, signature = '', checkT = 0;

  function makePlate() {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 140;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false }));
    sprite.scale.set(3.4, 0.93, 1);
    return { cv, tex, sprite, text: '' };
  }
  function drawPlate(d, entry, marker) {
    const rar = rarityByName(entry.rarity);
    const title = (entry.active ? '★ ' : '') + entry.name;
    const sub = marker
      ? (entry.active ? 'Active companion — with you' : 'Out in the world')
      : `Lv ${entry.level} · ${dragonElement(entry)} · ${entry.rarity}`;
    const key = title + '|' + sub;
    if (d.plate.text === key) return;
    d.plate.text = key;
    const g = d.plate.cv.getContext('2d');
    g.clearRect(0, 0, 512, 140);
    g.fillStyle = 'rgba(43,29,85,.88)';
    g.strokeStyle = rar?.color || '#e8b94f'; g.lineWidth = 5;
    g.beginPath(); g.roundRect(56, 14, 400, 112, 26); g.fill(); g.stroke();
    g.textAlign = 'center';
    g.fillStyle = '#fff6dd'; g.font = 'bold 46px Trebuchet MS, sans-serif';
    g.fillText(title, 256, 66, 380);
    g.fillStyle = rar?.color || '#ffd9e8'; g.font = 'bold 30px Trebuchet MS, sans-serif';
    g.fillText(sub, 256, 108, 380);
    d.plate.tex.needsUpdate = true;
  }

  function buildDisplay(entry) {
    const kind = dragonKind(entry);
    let root, anim = null, baby = null;
    if (entry.id === ZEPHYRA_ID) {
      const model = createDragonModel();
      anim = createAnimator(model); root = model.root;
    } else if (entry.legendaryId) {
      const def = legendaryById(entry.legendaryId);
      const model = createLegendaryModel(def);
      anim = createLegendaryAnimator(model, def); root = model.root;
    } else {
      baby = createBabyDragon(entry.palette || {});
      root = baby.root;
    }
    // Resting pose variety, deterministic per dragon.
    if (anim) anim.play(hash(entry.id) % 3 === 0 ? 'rest' : 'idle', 0.1);
    root.visible = false;
    group.add(root);
    const plate = makePlate(); plate.sprite.visible = false; group.add(plate.sprite);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(kind === 'adult' ? 2.1 : 0.95, 0.09, 8, 36).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#e8b94f', transparent: true, opacity: 0.55 }));
    ring.visible = false; group.add(ring);
    const collider = { x: 0, z: 0, r: kind === 'adult' ? 1.55 : 0.7,
      top: PALACE.y + 3, enabled: false, dynamic: true };
    colliders.push(collider);
    const d = { root, anim, baby, plate, ring, collider, kind,
      paletteKey: JSON.stringify(entry.palette || {}) };
    displays.set(entry.id, d);
    return d;
  }

  function refresh(force = false) {
    collection = eggs.collection();
    const sig = JSON.stringify([
      collection.map((d) => [d.id, d.name, d.level, d.xp, d.active, d.palette]),
      eggs.state.stable,
    ]);
    if (!force && sig === signature) return;
    signature = sig;
    const resolved = assignPerches(collection, eggs.state.stable);
    assignments = resolved.assignments;
    unassigned = resolved.unassigned;
    capacity = resolved.capacity;
    // Persist resolved assignments so perches survive a restart exactly.
    if (JSON.stringify(eggs.state.stable.assignments) !== JSON.stringify(assignments)) {
      eggs.state.stable.assignments = { ...assignments };
      eggs.persist();
    }
    const disp = sanctuaryDisplay(collection, assignments, eggs.activeId);
    displayedIds = disp.displayed; markerIds = disp.markers;
    if (!collection.some((d) => d.id === selectedId))
      selectedId = collection[0]?.id ?? null;

    for (const entry of collection) {
      const slot = slotById(assignments[entry.id]);
      const shown = displayedIds.includes(entry.id);
      const marker = markerIds.includes(entry.id);
      if (!slot || (!shown && !marker)) {
        const d = displays.get(entry.id);
        if (d) { d.root.visible = false; d.plate.sprite.visible = false;
          d.ring.visible = false; d.collider.enabled = false; }
        continue;
      }
      const d = displays.get(entry.id) ?? buildDisplay(entry);
      if (d.baby && d.paletteKey !== JSON.stringify(entry.palette || {})) {
        d.baby.setPalette(entry.palette || {});
        d.paletteKey = JSON.stringify(entry.palette || {});
      }
      const w = slotWorld(slot);
      d.root.visible = shown;
      d.root.position.set(w.x, w.y, w.z);
      d.root.rotation.set(0, slot.yaw, 0);
      d.root.scale.setScalar(slot.scale);
      d.plate.sprite.visible = true;
      const plateY = marker ? w.y + 1.7
        : w.y + (d.kind === 'adult' ? 3.15 : 2.0);
      d.plate.sprite.position.set(w.x, plateY, w.z);
      const pk = d.kind === 'adult' ? 1 : 0.78;
      d.plate.sprite.scale.set(3.4 * pk, 0.93 * pk, 1);
      drawPlate(d, entry, marker);
      d.ring.visible = true;
      d.ring.position.set(w.x, PALACE.y + 0.32, w.z);
      d.ring.material.color.set(rarityByName(entry.rarity)?.color || '#e8b94f');
      d.ring.material.opacity = marker ? 0.9 : 0.45;
      d.collider.x = w.x; d.collider.z = w.z;
      d.collider.enabled = shown && slot.y < 1; // perch babies are overhead
    }
    if (!panel.hidden) renderPanel();
  }

  // --- panel ------------------------------------------------------------
  function statusOf(entry) {
    const slot = slotById(assignments[entry.id]);
    if (entry.active) return '★ Active companion — travelling with you';
    if (slot && markerIds.includes(entry.id)) return 'Out in the world';
    if (slot) return 'Resting at the ' + slot.label.toLowerCase();
    if (eggs.state.stable.released.includes(entry.id))
      return 'Released from the sanctuary — still in your collection';
    return 'No free perch right now — still in your collection';
  }

  function renderPanel() {
    const entry = collection.find((d) => d.id === selectedId) ?? collection[0];
    if (!entry) { panel.hidden = true; return; }
    selectedId = entry.id;
    const rar = rarityByName(entry.rarity);
    const hp = dragonHealth(entry);
    const xpNeed = dragonXpForLevel(entry.level);
    const assigned = !!assignments[entry.id];
    const used = Object.keys(assignments).length;
    panel.innerHTML = `
      <h3>🐲 Dragon Sanctuary</h3>
      <p class="stablecap">🏰 Palace Lv ${eggs.state.palace?.level ?? 1} ·
        Perches ${used}/${capacity.total} ·
        adults ${collection.filter((d) => dragonKind(d) === 'adult' && assignments[d.id]).length}/${capacity.adult} ·
        babies ${collection.filter((d) => dragonKind(d) === 'baby' && assignments[d.id]).length}/${capacity.baby}</p>
      <div class="collist">${collection.map((d) =>
        `<button data-id="${esc(d.id)}" class="${d.id === selectedId ? 'sel' : ''}">
          ${d.active ? '★ ' : ''}${esc(d.name)}
          <span style="color:${rarityByName(d.rarity)?.color || '#ffcf4d'}">${esc(d.rarity)}</span>
          ${assignments[d.id] ? '' : ' · no perch'}</button>`).join('')}
      </div>
      <p><b>${esc(entry.name)}</b> · ${esc(entry.species)}<br>
      <b style="color:${rar?.color || '#ffcf4d'}">${esc(entry.rarity)}</b> ·
      ${esc(dragonElement(entry))} element · ${esc(entry.age || '')}<br>
      Level ${entry.level} · XP ${entry.xp ?? 0}/${xpNeed}<br>
      Health ${hp.hp}/${hp.maxHp} (resting)</p>
      <div class="bar"><i style="width:${Math.round(hp.hp / hp.maxHp * 100)}%;background:#f0567a"></i></div>
      <div class="bar"><i style="width:${Math.min(100, Math.round((entry.xp ?? 0) / xpNeed * 100))}%;background:#55d6c2"></i></div>
      <p class="lore">${esc(statusOf(entry))}</p>
      ${entry.id !== ZEPHYRA_ID
        ? `<div class="rename"><input maxlength="16" value="${esc(entry.name)}" aria-label="Dragon name">
             <button data-a="rename">Rename</button></div>`
        : '<p class="lore">Zephyra keeps her name — it is older than the palace.</p>'}
      <div class="actions">
        ${entry.active
          ? '<button disabled>★ Active companion</button>'
          : `<button data-a="active">Make active companion</button>`}
        ${assigned
          ? '<button data-a="release">Release from sanctuary</button>'
          : '<button data-a="assign">Assign to sanctuary</button>'}
        <button data-a="close">Close (G)</button>
      </div>
      <p class="lore">Releasing only frees the perch — ${esc(entry.name)} stays
        in your collection with level, XP and appearance, and can be
        assigned back any time.</p>`;
    const nameBox = panel.querySelector('.rename input');
    if (nameBox) nameBox.onkeydown = (e) => { if (e.code !== 'Escape') e.stopPropagation(); };
    panel.querySelectorAll('.collist button').forEach((b) => b.onclick = () => {
      b.blur(); select(b.dataset.id);
    });
    panel.querySelectorAll('[data-a]').forEach((b) => b.onclick = () => {
      b.blur();
      const a = b.dataset.a;
      if (a === 'close') { closePanel(); return; }
      if (a === 'rename') {
        const v = panel.querySelector('.rename input').value.trim();
        if (v) { eggs.rename(entry.id, v); hud.toast('Renamed to ' + v, 2400); }
      } else if (a === 'active') {
        makeActive(entry);
      } else if (a === 'release') {
        releaseFromStable(eggs.state, entry.id);
        eggs.persist(); signature = ''; refresh(true);
        hud.toast(entry.name + ' released from the sanctuary — still in your collection', 3600);
      } else if (a === 'assign') {
        assignToStable(eggs.state, entry.id, null);
        eggs.persist(); signature = ''; refresh(true);
        hud.toast(assignments[entry.id]
          ? entry.name + ' assigned to the ' + slotById(assignments[entry.id]).label.toLowerCase()
          : 'No free perch for ' + entry.name + ' yet', 3200,
          assignments[entry.id] ? 'discovery' : 'warning');
      }
      signature = ''; refresh(true);
    });
  }

  function select(id) {
    selectedId = id;
    setStableSelected(eggs.state, id);
    eggs.persist();
    renderPanel();
  }
  function openPanel(id) {
    refresh(true);
    if (id) { selectedId = id; setStableSelected(eggs.state, id); eggs.persist(); }
    panel.hidden = false;
    document.exitPointerLock?.();
    renderPanel();
  }
  function closePanel() { panel.hidden = true; }

  function makeActive(entry) {
    if (riding?.mounted) {
      hud.toast('Land and dismount before switching dragons', 3200, 'warning');
      return;
    }
    // The new companion is embodied beside the player in the sanctuary;
    // the previous companion takes its perch (or, for Zephyra while a
    // baby is active, stays embodied in the world). No record changes.
    const p = lastPlayer ?? { x: PALACE.x + 20.5, z: PALACE.z + 24 };
    const toward = Math.atan2(PALACE.x + 20.5 - p.x, PALACE.z + 24 - p.z);
    const placeAt = new THREE.Vector3(
      p.x + Math.sin(toward) * 3.2, PALACE.y, p.z + Math.cos(toward) * 3.2);
    if (eggs.setActive(entry.id, placeAt)) {
      hud.toast('★ ' + entry.name + ' is now your active companion', 3200);
    }
    signature = ''; refresh(true);
  }

  // G interacts with the nearest sanctuary dragon. Capture phase so a
  // nearby palace door does not also toggle on the same press.
  addEventListener('keydown', (e) => {
    if (e.repeat || e.target?.tagName === 'INPUT') return;
    if (e.code === 'Escape' && !panel.hidden) { closePanel(); return; }
    if (e.code !== 'KeyG' || riding?.mounted) return;
    if (!panel.hidden) {
      e.stopPropagation(); e.stopImmediatePropagation();
      closePanel(); return;
    }
    if (nearId) {
      e.stopPropagation(); e.stopImmediatePropagation();
      openPanel(nearId);
    }
  }, true);

  eggs.onChange(() => { signature = ''; refresh(true); });
  refresh(true);

  function update(dt, t, player) {
    lastPlayer = player;
    checkT -= dt;
    if (checkT <= 0) { checkT = 0.5; refresh(); }
    const lx = player.x - PALACE.x, lz = player.z - PALACE.z;
    const inSanctuary = palaceRoomAt(lx, lz) === 'sanctuary'
      && Math.abs(player.y - PALACE.y) < 6;
    const nearPalace = Math.abs(lx) < 60 && Math.abs(lz) < 60;
    group.visible = Math.abs(lx) < 130 && Math.abs(lz) < 130; // Stage 12 cull

    // Idle animation only matters near the palace.
    if (nearPalace) {
      for (const id of displayedIds) {
        const d = displays.get(id);
        if (!d || !d.root.visible) continue;
        if (d.anim) d.anim.mixer.update(dt);
        else if (d.baby) d.baby.animate(dt, t + hash(id) % 10,
          { speed: 0, following: false, excited: 0.25, lookYaw: 0 });
        d.ring.material.opacity = 0.4 + Math.sin(t * 2.4 + hash(id)) * 0.15;
      }
      for (const id of markerIds) {
        const d = displays.get(id);
        if (d) d.ring.material.opacity = 0.7 + Math.sin(t * 3) * 0.3;
      }
    }

    nearId = null;
    if (inSanctuary && !riding?.mounted) {
      let best = 4.8;
      for (const entry of collection) {
        const slot = slotById(assignments[entry.id]);
        if (!slot) continue;
        const w = slotWorld(slot);
        const dist = Math.hypot(player.x - w.x, player.z - w.z);
        const range = dragonKind(entry) === 'adult' ? 4.8 : 3.8;
        if (dist < Math.min(best, range)) { best = dist; nearId = entry.id; }
      }
    }
    if (nearId && panel.hidden) {
      const entry = collection.find((d) => d.id === nearId);
      prompt.textContent = `G — ${entry.active ? '★ ' : ''}${entry.name} · Lv ${entry.level} ${dragonElement(entry)}`;
      prompt.hidden = false;
    } else prompt.hidden = true;
    return nearId;
  }

  return {
    group, update, refresh, openPanel, closePanel,
    get panel() { return panel; },
    get nearId() { return nearId; },
    get assignments() { return { ...assignments }; },
    get unassigned() { return [...unassigned]; },
    get displayedIds() { return [...displayedIds]; },
    get markerIds() { return [...markerIds]; },
    get capacity() { return { ...capacity }; },
    get selectedId() { return selectedId; },
  };
}
