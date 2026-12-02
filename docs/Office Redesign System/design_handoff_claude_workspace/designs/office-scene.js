// <office-scene> — vanilla three.js port of packages/web/src/scene (Office, Room, Furniture, Character, Links, layout.ts).
// Attributes: theme (modern|vikings), scenario (busy|quiet|empty), labels (current|redesign), selected, focus ("x,z,zoomMul"), stale, themed-names
(function () {
  if (customElements.get('office-scene')) return;
  let T = null;
  const load = () => (T ? Promise.resolve(T) : import('https://esm.sh/three@0.160.0').then((m) => (T = m)));

  const COLOR_HEX = { red: '#ef4444', blue: '#3b82f6', green: '#22c55e', yellow: '#eab308', purple: '#a855f7', orange: '#f97316', pink: '#ec4899', cyan: '#06b6d4' };

  // ---------------------------------------------------------------- layout (copied from shared/src/layout.ts)
  function createLayout() {
    let fid = 0;
    const f = (type, x, z, rot = 0, color) => ({ id: 'f' + ++fid, type, x, z, rot, color });
    const room = (id, name, x, z, w, d, roles, extra = {}) => ({ id, name, kind: 'work', x, z, w, d, floorColor: '#2a3441', roles, ...extra });
    const desks = (r, n, s = 1.5, sp = 2.2) => Array.from({ length: n }, (_, i) => f('desk', r.x + s + i * sp, r.z + 2.4));
    const rooms = [
      room('ops', 'Ops · SRE', 0, 0, 6, 7, ['sre'], { floorColor: '#26313a' }),
      room('be-room', 'BE Room · Worktrees', 6, 0, 8, 7, ['be-engineer']),
      room('em-office', 'EM Office · You', 14, 0, 7, 7, [], { kind: 'em-office', floorColor: '#4a3426' }),
      room('tech-lead', 'Tech Lead', 21, 0, 5, 7, ['tech-lead']),
      room('spec-desk', 'Spec Desk', 26, 0, 5, 7, ['spec-writer']),
      room('fe-room', 'FE Room', 0, 7, 7, 7, ['fe-engineer']),
      room('data-room', 'Data Room', 7, 7, 7, 7, ['data-engineer'], { subtitle: 'on demand' }),
      room('review-room', 'Review Room', 14, 7, 7, 7, ['code-reviewer'], { kind: 'meeting' }),
      room('security', 'Security', 21, 7, 5, 7, ['security-reviewer'], { subtitle: 'on demand' }),
      room('qa-lab', 'QA Lab', 26, 7, 5, 7, ['qa-engineer']),
      room('library', 'Library', 0, 14, 10, 8, ['tech-writer'], { kind: 'library', floorColor: '#2d3a33' }),
      room('hot-desks', 'Hot Desks', 10, 14, 10, 8, ['*'], { subtitle: 'contractors & others' }),
      room('pantry', 'Pantry', 20, 14, 11, 8, [], { kind: 'pantry', floorColor: '#3b3324' }),
    ];
    const R = Object.fromEntries(rooms.map((r) => [r.id, r]));
    const furniture = [
      ...desks(R['ops'], 2), f('server-rack', 5.2, 5.6, 0), f('plant', 0.7, 6.3),
      ...desks(R['be-room'], 3), f('plant', 13.3, 6.3),
      f('desk', 17.5, 2.4), f('rug', 17.5, 4.6), f('sofa', 17.5, 6, 2), f('plant', 14.7, 0.9), f('lamp', 20.3, 0.9),
      ...desks(R['tech-lead'], 1, 2.5), f('whiteboard', 24.6, 5.2, 3),
      ...desks(R['spec-desk'], 1, 2.5), f('plant', 30.3, 6.3),
      ...desks(R['fe-room'], 2), f('plant', 0.7, 13.3),
      ...desks(R['data-room'], 2, 2), f('server-rack', 13.2, 12.6, 3),
      ...desks(R['review-room'], 2, 2.3), f('meeting-table', 17.5, 11.5), f('whiteboard', 14.4, 11.5, 1),
      ...desks(R['security'], 1, 2.5), f('plant', 25.3, 13.3),
      ...desks(R['qa-lab'], 2, 1.4, 2.2), f('plant', 30.3, 13.3),
      ...desks(R['library'], 2, 2.5, 3), f('bookshelf', 1, 19, 1), f('bookshelf', 1, 20.6, 1), f('bookshelf', 9.3, 19, 3), f('rug', 5, 19.2), f('lamp', 5, 21.2),
      ...desks(R['hot-desks'], 4, 1.4), f('plant', 10.7, 21.3), f('arcade', 19.2, 21.0, 3),
      f('meeting-table', 25.5, 18.2), f('coffee-machine', 21, 15, 0), f('water-cooler', 22.3, 15, 0), f('sofa', 29.6, 18.2, 3), f('plant', 30.3, 21.3), f('plant', 20.7, 21.3),
    ];
    return { width: 31, depth: 22, rooms, furniture };
  }
  const rotOff = (dx, dz, rot) => { const r = ((rot % 4) + 4) % 4; return r === 0 ? [dx, dz] : r === 1 ? [-dz, dx] : r === 2 ? [-dx, -dz] : [dz, -dx]; };
  const roomAt = (L, x, z) => L.rooms.find((r) => x >= r.x && x < r.x + r.w && z >= r.z && z < r.z + r.d);
  const deskSeat = (d) => { const [dx, dz] = rotOff(0, -0.85, d.rot); return { x: d.x + dx, z: d.z + dz, facing: Math.atan2(-dx, -dz) }; };

  const ROLES = {
    'code-reviewer': { name: 'Distinguished Eng.', color: 'yellow', acc: 'glasses', hair: '#9ca3af' },
    'be-engineer': { name: 'BE Engineer', color: 'blue', acc: 'none', hair: '#3b2a20' },
    'data-engineer': { name: 'Data Engineer', color: 'purple', acc: 'glasses', hair: '#1f2937' },
    'fe-engineer': { name: 'FE Engineer', color: 'cyan', acc: 'beanie', hair: '#6b4423' },
    'qa-engineer': { name: 'QA Engineer', color: 'green', acc: 'cap', hair: '#a16207' },
    'security-reviewer': { name: 'Security Reviewer', color: 'red', acc: 'cap', hair: '#1f2937' },
    'spec-writer': { name: 'Spec Writer', color: 'pink', acc: 'glasses', hair: '#6b4423' },
    sre: { name: 'SRE', color: 'red', acc: 'headset', hair: '#3b2a20' },
    'tech-lead': { name: 'Tech Lead', color: 'orange', acc: 'tie', hair: '#1f2937' },
    'tech-writer': { name: 'Tech Writer', color: 'pink', acc: 'none', hair: '#a16207' },
  };
  const VIKING_NAMES = { 'code-reviewer': 'Lawspeaker', 'be-engineer': 'Smith', 'data-engineer': 'Well-keeper', 'fe-engineer': 'Rune Carver', 'qa-engineer': 'Shield-tester', 'security-reviewer': 'Shield Warden', 'spec-writer': 'Saga Scribe', sre: 'Shipwright', 'tech-lead': 'Chieftain', 'tech-writer': 'Skald' };

  const SCENARIOS = {
    busy: {
      agents: [
        { key: 'tl', role: 'tech-lead', status: 'working', bubble: 'updating the task list' },
        { key: 'sre', role: 'sre', status: 'working', bubble: 'staging Vault: no change', parent: 'tl' },
        { key: 'be1', role: 'be-engineer', status: 'working', bubble: 'typecheck', parent: 'tl', name: 'BE Engineer 1' },
        { key: 'be2', role: 'be-engineer', status: 'waiting', bubble: 'needs OK: Run the budget tests', parent: 'tl', name: 'BE Engineer 2' },
        { key: 'data', role: 'data-engineer', status: 'waiting', bubble: 'asks: Run the new index migration on staging now?', parent: 'tl' },
        { key: 'rev', role: 'code-reviewer', status: 'reviewing', bubble: 'peer-reviewing B2 · 2 findings', parent: 'tl' },
        { key: 'qa', role: 'qa-engineer', status: 'working', bubble: '3 curls for localhost:3000', parent: 'tl' },
      ],
      waiting: ['be2', 'data'],
    },
    quiet: { agents: [{ key: 'tl', role: 'tech-lead', status: 'idle', bubble: 'quiet since 12 min' }], waiting: [] },
    empty: { agents: [], waiting: [] },
  };

  const THEMES = {
    modern: {
      bg: '#141920', ground: '#10151b', wall: '#3d4757', wallH: 0.5, hemi: ['#dbeafe', '#1e293b', 1.6], sun: ['#ffffff', 2.4],
      status: { working: '#4ade80', reviewing: '#facc15', waiting: '#fb923c', idle: '#9ca3af', absent: '#475569' },
      deleg: { color: '#60a5fa', dash: '7 5', width: 2 }, wait: { color: '#fb923c', dash: '7 5', width: 2 },
      decal: { font: '600 64px "Geist Mono", ui-monospace, monospace', color: 'rgba(190,205,222,0.78)', em: 'rgba(253,186,116,0.85)', track: 8, upper: true },
      tag: { bg: 'rgba(13,17,23,0.92)', border: '#334155', text: '#e6e9ee', mute: '#9aa5b4', font: '"Geist", system-ui, sans-serif', mono: '"Geist Mono", ui-monospace, monospace', radius: '6px', em: '#f97316', emText: '#111' },
    },
    vikings: {
      bg: '#0b1118', ground: '#76838f', wall: '#4a3424', wallH: 0.55, hemi: ['#b8c9dc', '#1a1410', 1.25], sun: ['#d6e4ff', 2.0], snow: true,
      status: { working: '#7fd17a', reviewing: '#e8c14a', waiting: '#ff8a3d', idle: '#a3a9ae', absent: '#5c544b' },
      deleg: { color: '#d8b98a', dash: '1.5 6', width: 2.5, cap: 'round' }, wait: { color: '#ff8a3d', dash: '9 5', width: 2.2 },
      decal: { font: '600 66px "Cinzel", Georgia, serif', color: 'rgba(240,224,194,0.8)', em: 'rgba(255,170,100,0.9)', track: 6, upper: true },
      tag: { bg: 'rgba(24,18,13,0.94)', border: '#6b4f36', text: '#efe6d6', mute: '#b8a68c', font: '"Alegreya Sans", system-ui, sans-serif', mono: '"JetBrains Mono", ui-monospace, monospace', radius: '3px', em: '#ff8a3d', emText: '#1a0f08' },
      rooms: {
        ops: ['Longship Dock', '#3d4349'], 'be-room': ['The Forge', '#4b3a2a'], 'em-office': ["Jarl's High Seat", '#5e3b22'], 'tech-lead': ["Chieftain's Table", '#4e3a28'], 'spec-desk': ['Saga Scribe', '#4e3a28'],
        'fe-room': ['Rune Carvers', '#4b3a2a'], 'data-room': ["Mímir's Well", '#3b4248'], 'review-room': ['The Thing', '#4e3a28'], security: ['Shield Wall', '#40454b'], 'qa-lab': ['Proving Grounds', '#43403a'],
        library: ['Rune Stones', '#3e4436'], 'hot-desks': ['Mercenary Camp', '#4b3a2a'], pantry: ['Mead Hall', '#5a4029'],
      },
    },
  };

  Object.assign(THEMES, {
    fantasy: {
      bg: '#0d0f17', ground: '#2c3a2a', slab: '#3b3d44', wall: '#6e727c', wallH: 0.6, hemi: ['#c9d2ff', '#1a1520', 1.3], sun: ['#ffe9c4', 2.1],
      status: { working: '#5fcf7a', reviewing: '#f0c64a', waiting: '#ff9a3c', idle: '#a8a8b3', absent: '#55566a' },
      deleg: { color: '#b49cff', dash: '1.5 6', width: 3, cap: 'round' }, wait: { color: '#ff9a3c', dash: '8 5', width: 2.2 },
      decal: { font: '400 70px "IM Fell English SC", Georgia, serif', color: 'rgba(240,230,205,0.85)', em: 'rgba(255,205,120,0.95)', track: 3, upper: false },
      tag: { bg: 'rgba(28,22,16,0.94)', border: '#8a6d3b', text: '#f3e7cc', mute: '#c9b48a', font: '"Crimson Pro", Georgia, serif', mono: '"JetBrains Mono", monospace', radius: '2px', em: '#d4a63a', emText: '#1a1206' },
      rooms: { ops: ['Gatehouse', '#4a4d55'], 'be-room': ['Smithy', '#4a4640'], 'em-office': ['Throne Room', '#3a2a3e'], 'tech-lead': ['War Room', '#4a4d55'], 'spec-desk': ['Scriptorium', '#4b4436'], 'fe-room': ['Illuminators', '#4b4436'], 'data-room': ["Alchemist's Vault", '#353a48'], 'review-room': ['Council Chamber', '#4a4d55'], security: ['Watchtower', '#4a4d55'], 'qa-lab': ['Testing Dungeon', '#3a3c42'], library: ['Mage Tower Library', '#3a3550'], 'hot-desks': ["Adventurers' Guild", '#4b4436'], pantry: ['Tavern', '#5a4029'] },
    },
    renaissance: {
      bg: '#e9dfc9', ground: '#cdb58a', slab: '#a98a5c', wall: '#d6ad72', wallH: 0.55, hemi: ['#fff4e0', '#8a6a48', 1.7], sun: ['#fff1d6', 2.3],
      status: { working: '#2f8a3f', reviewing: '#b98a0a', waiting: '#d9580f', idle: '#7f7568', absent: '#b9ad97' },
      deleg: { color: '#6b4a2b', dash: '10 3 2 3', width: 1.8 }, wait: { color: '#c2410c', dash: '8 4', width: 2.2 },
      decal: { font: 'italic 600 74px "Cormorant Garamond", Georgia, serif', color: 'rgba(66,42,22,0.8)', em: 'rgba(140,40,20,0.9)', track: 2, upper: false },
      tag: { bg: 'rgba(250,244,230,0.97)', border: '#b89b6e', text: '#2e2116', mute: '#6e5840', font: '"EB Garamond", Georgia, serif', mono: '"JetBrains Mono", monospace', radius: '2px', em: '#8c2d1a', emText: '#fbf3e2' },
      rooms: { ops: ['Waterworks', '#9aa39a'], 'be-room': ["Engineers' Workshop", '#8a6040'], 'em-office': ["Patron's Study", '#e4ddd0'], 'tech-lead': ["Maestro's Studio", '#b8693f'], 'spec-desk': ['Codex Desk', '#b8693f'], 'fe-room': ["Painters' Atelier", '#b8693f'], 'data-room': ['Counting House', '#8a6040'], 'review-room': ['The Accademia', '#e4ddd0'], security: ["Locksmiths' Guild", '#8a6040'], 'qa-lab': ['Hall of Experiments', '#b8693f'], library: ['Biblioteca', '#8a6040'], 'hot-desks': ["Apprentices' Bench", '#b8693f'], pantry: ['Courtyard Loggia', '#d8c6a0'] },
    },
    futuristic: {
      bg: '#05070f', ground: '#070b18', wall: '#7fd8ff', wallH: 0.45, glass: true, grid: true, hemi: ['#a8c0ff', '#140a24', 1.5], sun: ['#cfe0ff', 1.8],
      status: { working: '#3dffa2', reviewing: '#ffe14d', waiting: '#ff8a2a', idle: '#8b9bb4', absent: '#3a4660' },
      deleg: { color: '#22d3ee', dash: '16 4', width: 2.2 }, wait: { color: '#ff8a2a', dash: '6 4', width: 2.2 },
      decal: { font: '700 60px "Space Mono", monospace', color: 'rgba(110,225,255,0.88)', em: 'rgba(255,120,220,0.95)', track: 9, upper: true },
      tag: { bg: 'rgba(6,12,28,0.9)', border: 'rgba(34,211,238,0.5)', text: '#e6f6ff', mute: '#8fb4c8', font: '"Chakra Petch", system-ui, sans-serif', mono: '"Space Mono", monospace', radius: '0px', em: '#ff4fd8', emText: '#14001a' },
      rooms: { ops: ['Reactor & Docking', '#121a2e'], 'be-room': ['Core Systems Bay', '#0f1730'], 'em-office': ['Command Bridge', '#1a1033'], 'tech-lead': ['Ops Deck', '#0f1730'], 'spec-desk': ['Mission Planning', '#0f1730'], 'fe-room': ['Holo Studio', '#101a36'], 'data-room': ['Quantum Vault', '#120f30'], 'review-room': ['Review Pod', '#0f1730'], security: ['Defense Grid', '#1a0f22'], 'qa-lab': ['Simulation', '#0f1730'], library: ['Archive Core', '#0e1a2a'], 'hot-desks': ['Drone Bay', '#0f1730'], pantry: ['Hydroponics Lounge', '#0d2020'] },
    },
  });

  // ---------------------------------------------------------------- helpers
  const glyphHTML = (status, col, size = 9) => {
    const s = size;
    if (status === 'working') return `<i style="display:inline-block;flex:none;width:${s}px;height:${s}px;border-radius:50%;background:${col}"></i>`;
    if (status === 'reviewing') return `<i style="display:inline-block;flex:none;width:${s - 1}px;height:${s - 1}px;background:${col};transform:rotate(45deg)"></i>`;
    if (status === 'waiting') return `<i style="display:inline-flex;flex:none;align-items:flex-end;justify-content:center;width:${s + 3}px;height:${s + 1}px;background:${col};clip-path:polygon(50% 0,100% 100%,0 100%);font:800 8px/1 sans-serif;color:#111;padding-bottom:0">!</i>`;
    if (status === 'idle') return `<i style="display:inline-block;flex:none;width:${s}px;height:${s}px;border-radius:50%;border:2px solid ${col}"></i>`;
    return `<i style="display:inline-block;flex:none;width:${s}px;height:${s}px;border-radius:50%;border:1.5px dashed ${col}"></i>`;
  };

  class OfficeScene extends HTMLElement {
    static get observedAttributes() { return ['theme', 'scenario', 'labels', 'selected', 'focus', 'stale', 'themed-names', 'view', 'select-room']; }
    connectedCallback() {
      this.style.display = 'block'; this.style.position = 'relative'; this.style.overflow = 'hidden';
      if (!this.style.width) this.style.width = '100%';
      if (!this.style.height) this.style.height = '100%';
      this.wrap = document.createElement('div');
      this.wrap.style.cssText = 'position:absolute;inset:0';
      this.appendChild(this.wrap);
      this.alive = true;
      const go = () => Promise.all([load(), document.fonts ? document.fonts.ready : null]).then(() => this.alive && !this.ready && this.init());
      const io0 = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io0.disconnect(); go(); } }, { rootMargin: '400px' }); io0.observe(this);
    }
    disconnectedCallback() { this.alive = false; cancelAnimationFrame(this.raf); this.ro && this.ro.disconnect(); this.io && this.io.disconnect(); this.renderer && this.renderer.dispose(); }
    attributeChangedCallback() { if (this.ready) { clearTimeout(this._t); this._t = setTimeout(() => this.rebuild(), 30); } }
    get theme() { return THEMES[this.getAttribute('theme')] ? this.getAttribute('theme') : 'modern'; }

    init() {
      const r = (this.renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }));
      r.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
      r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
      r.toneMapping = T.ACESFilmicToneMapping; r.outputColorSpace = T.SRGBColorSpace;
      r.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
      this.wrap.appendChild(r.domElement);
      this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this.svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible';
      this.wrap.appendChild(this.svg);
      this.labelLayer = document.createElement('div');
      this.labelLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
      this.wrap.appendChild(this.labelLayer);
      if (!document.getElementById('office-scene-kf')) {
        const st = document.createElement('style'); st.id = 'office-scene-kf';
        st.textContent = '@keyframes osdash{to{stroke-dashoffset:-48}}';
        document.head.appendChild(st);
      }
      this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
      this.ray = new T.Raycaster(); this.mouse = new T.Vector2(); this.hovered = null;
      this.addEventListener('pointermove', (e) => { const b = this.getBoundingClientRect(); this.mouse.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); this.pointerIn = true; });
      this.addEventListener('pointerleave', () => { this.pointerIn = false; this.hovered = null; });
      this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this);
      this.visible = true;
      this.io = new IntersectionObserver((es) => { this.visible = es[0].isIntersecting; }); this.io.observe(this);
      this.clock = new T.Clock();
      this.ready = true;
      this.rebuild();
      let last = 0; const loop = (ts) => { this.raf = requestAnimationFrame(loop); if (!this.visible || document.hidden || ts - last < 45) return; last = ts; this.frame(); };
      loop();
    }

    resize() {
      const w = this.clientWidth, h = this.clientHeight;
      if (!w || !h || !this.renderer) return;
      this.renderer.setSize(w, h, false);
      Object.assign(this.camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 });
      this.fit();
    }
    fit() {
      const w = this.clientWidth, h = this.clientHeight, L = this.layout; if (!L || !w) return;
      let cx = L.width / 2, cz = L.depth / 2;
      const span = L.width + L.depth;
      let zoom = Math.min(w / (span * 0.72 + 2), h / (span * 0.42 + 3));
      const fo = (this.getAttribute('focus') || '').split(',').map(Number);
      if (fo.length === 3 && fo.every((n) => !isNaN(n))) { cx = fo[0]; cz = fo[1]; zoom *= fo[2]; }
      if (this.getAttribute('view') === 'top') {
        this.camera.position.set(cx, 90, cz + 0.01); this.camera.up.set(0, 0, -1);
        this.camera.zoom = Math.min(w / (L.width + 3), h / (L.depth + 3)) * (fo.length === 3 ? fo[2] : 1); this.camera.lookAt(cx, 0, cz); this.camera.updateProjectionMatrix(); return;
      }
      this.camera.up.set(0, 1, 0);
      const el = (35.264 * Math.PI) / 180, az = Math.PI / 4, dist = 90;
      this.camera.position.set(cx + dist * Math.cos(el) * Math.sin(az), dist * Math.sin(el), cz + dist * Math.cos(el) * Math.cos(az));
      this.camera.zoom = zoom; this.camera.lookAt(cx, 0, cz); this.camera.updateProjectionMatrix();
    }

    // -------------------------------------------------------------- materials / blocks
    mat(color, o = {}) {
      const k = [color, o.emissive, o.ei, o.opacity].join('|');
      let m = this.mats.get(k);
      if (!m) {
        m = new T.MeshStandardMaterial({ color, roughness: 0.8, flatShading: !!o.flat });
        if (o.emissive) { m.emissive = new T.Color(o.emissive); m.emissiveIntensity = o.ei ?? 1; }
        if (o.opacity !== undefined && o.opacity < 1) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
        this.mats.set(k, m);
      }
      return m;
    }
    box(g, s, p, c, o = {}) { const m = new T.Mesh(new T.BoxGeometry(...s), o.material || this.mat(c, o)); m.position.set(...p); if (o.rot) m.rotation.set(...o.rot); m.castShadow = o.shadow !== false; m.receiveShadow = true; g.add(m); return m; }
    cyl(g, r, rb, h, p, c, o = {}) { const m = new T.Mesh(new T.CylinderGeometry(r, rb ?? r, h, o.seg || 12), this.mat(c, o)); m.position.set(...p); if (o.rot) m.rotation.set(...o.rot); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; }
    cone(g, r, h, p, c, o = {}) { const m = new T.Mesh(new T.ConeGeometry(r, h, o.seg || 8), this.mat(c, { ...o, flat: true })); m.position.set(...p); m.castShadow = true; g.add(m); return m; }
    ico(g, r, p, c) { const m = new T.Mesh(new T.IcosahedronGeometry(r, 0), this.mat(c, { flat: true })); m.position.set(...p); m.castShadow = true; g.add(m); return m; }

    // -------------------------------------------------------------- build
    rebuild() { const th = THEMES[this.theme]; const fs = [th.decal.font, '600 12px ' + th.tag.font, '500 11px ' + th.tag.mono]; Promise.all(fs.map((f) => (document.fonts ? document.fonts.load(f).catch(() => 0) : 0))).then(() => this.alive && this.build()); }
    build() {
      const th = THEMES[this.theme];
      this.th = th;
      this.mats = new Map();
      const scene = (this.scene = new T.Scene());
      scene.background = new T.Color(th.bg);
      const L = (this.layout = createLayout());
      const cx = L.width / 2, cz = L.depth / 2, rad = Math.max(L.width, L.depth) * 0.8 + 4;
      scene.add(new T.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]));
      const sun = new T.DirectionalLight(th.sun[0], th.sun[1]);
      sun.position.set(cx - 12, 30, cz + 18); sun.target.position.set(cx, 0, cz); scene.add(sun.target);
      sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005;
      Object.assign(sun.shadow.camera, { left: -rad, right: rad, top: rad, bottom: -rad }); sun.shadow.camera.updateProjectionMatrix();
      scene.add(sun);
      this.flames = [];
      const vik = this.theme === 'vikings', thm = this.theme;
      this.spinners = [];
      if (thm === 'fantasy' || thm === 'renaissance' || thm === 'futuristic') {
        this.box(scene, [L.width + 40, 0.04, L.depth + 40], [cx, -0.05, cz], th.ground, { shadow: false });
        if (th.slab) this.box(scene, [L.width + 1.2, 0.12, L.depth + 1.2], [cx, -0.02, cz], th.slab, { shadow: false });
        if (th.grid) { const gh = new T.GridHelper(80, 80, '#1b3a5c', '#0f2038'); gh.position.set(cx, -0.02, cz); scene.add(gh); }
        const edge = [[-3, 4], [-4, 15], [34, 3], [35, 12], [33.5, 20], [8, -3.5], [22, -4], [-2.5, 24], [14, 25.5], [27, 25]];
        if (thm !== 'futuristic') edge.forEach(([x, z], i) => { const g = new T.Group(); g.position.set(x, 0, z); g.scale.setScalar(1.5 + (i % 3) * 0.4); if (thm === 'fantasy') { this.cyl(g, 0.08, 0.1, 0.4, [0, 0.2, 0], '#4a3322', { seg: 6 }); this.ico(g, 0.42, [0, 0.75, 0], i % 2 ? '#2f5d3a' : '#3d6e44'); } else { this.cyl(g, 0.05, 0.06, 0.2, [0, 0.1, 0], '#5a3d26', { seg: 6 }); this.cone(g, 0.18, 1.3, [0, 0.85, 0], '#3f5a34'); } scene.add(g); });
      } else if (vik) {
        this.box(scene, [L.width + 40, 0.04, L.depth + 40], [cx, -0.05, cz], th.ground, { shadow: false });
        this.box(scene, [L.width + 1.2, 0.12, L.depth + 1.2], [cx, -0.02, cz], '#2a2119', { shadow: false });
        // snowdrifts and pines at the edge
        [[-3, 4], [-4, 15], [34, 3], [35, 12], [33.5, 20], [8, -3.5], [22, -4], [-2.5, 24], [14, 25.5], [27, 25]].forEach(([x, z], i) => {
          const g = new T.Group(); g.position.set(x, 0, z); g.scale.setScalar(1.6 + (i % 3) * 0.4); this.pine(g); scene.add(g);
        });
      } else this.box(scene, [L.width + 6, 0.04, L.depth + 6], [cx, -0.03, cz], th.ground, { shadow: false });

      const useNames = this.getAttribute('themed-names') !== 'false';
      this.roomLabels = [];
      for (const rm of L.rooms) this.buildRoom(rm, useNames);
      for (const it of L.furniture) {
        const g = new T.Group(); g.position.set(it.x, 0.08, it.z); g.rotation.y = (-it.rot * Math.PI) / 2;
        ({ vikings: this.vikFurniture, fantasy: this.fanFurniture, renaissance: this.renFurniture, futuristic: this.futFurniture }[thm] || this.modFurniture).call(this, g, it.type, it.color); scene.add(g);
      }
      if (th.snow) this.addSnow();
      if (this.getAttribute('view') === 'top') { const gh = new T.GridHelper(L.width + 6, L.width + 6, '#2a3441', '#1b222c'); gh.position.set(cx, 0.1, cz); scene.add(gh); }
      const selR = L.rooms.find((r) => r.id === this.getAttribute('select-room'));
      if (selR) { const A = '#f97316', o = { emissive: A, shadow: false }, { x, z, w, d } = selR; this.box(scene, [w, 0.03, 0.06], [x + w / 2, 0.11, z], A, o); this.box(scene, [w, 0.03, 0.06], [x + w / 2, 0.11, z + d], A, o); this.box(scene, [0.06, 0.03, d], [x, 0.11, z + d / 2], A, o); this.box(scene, [0.06, 0.03, d], [x + w, 0.11, z + d / 2], A, o); [[x, z], [x + w, z], [x, z + d], [x + w, z + d]].forEach(([a, b]) => this.box(scene, [0.4, 0.22, 0.4], [a, 0.2, b], '#fff7ed', { emissive: A, ei: 0.5 })); }
      this.buildPeople();
      this._shadowFrames = 3;
      this.resize();
    }

    buildRoom(rm, useNames) {
      const th = this.th, vik = this.theme === 'vikings', S = this.scene;
      const { x, z, w, d } = rm;
      const vr = th.rooms && th.rooms[rm.id];
      const floor = vr ? vr[1] : rm.floorColor;
      const wall = th.rooms ? th.wall : rm.wallColor || th.wall;
      const H = th.wallH, T_ = vik ? 0.14 : this.theme === 'fantasy' ? 0.16 : 0.1, wy = 0.08 + H / 2, DOOR = 1.4, side = Math.max(0, (w - DOOR) / 2);
      this.box(S, [w - 0.04, 0.08, d - 0.04], [x + w / 2, 0.04, z + d / 2], floor, { shadow: false });
      const wallO = th.glass ? { material: (this._glass = this._glass || new T.MeshStandardMaterial({ color: '#7fd8ff', transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.2, depthWrite: false })), shadow: false } : {};
      if (vik) {
        const stone = ['ops', 'data-room', 'security', 'qa-lab'].includes(rm.id);
        if (stone) { for (let i = 0; i < Math.floor(w / 1.1); i++) for (let j = 0; j < Math.floor(d / 1.1); j++) if ((i + j) % 3 === 0) this.box(S, [0.95, 0.01, 0.95], [x + 0.6 + i * 1.1, 0.085, z + 0.6 + j * 1.1], '#4a5057', { shadow: false }); }
        else for (let zz = z + 0.6; zz < z + d - 0.2; zz += 0.6) this.box(S, [w - 0.2, 0.006, 0.025], [x + w / 2, 0.083, zz], '#2f2217', { shadow: false });
      }
      this.box(S, [w, H, T_], [x + w / 2, wy, z + T_ / 2], wall, wallO);
      this.box(S, [T_, H, d], [x + T_ / 2, wy, z + d / 2], wall, wallO);
      this.box(S, [T_, H, d], [x + w - T_ / 2, wy, z + d / 2], wall, wallO);
      if (side > 0.05) { this.box(S, [side, H, T_], [x + side / 2, wy, z + d - T_ / 2], wall, wallO); this.box(S, [side, H, T_], [x + w - side / 2, wy, z + d - T_ / 2], wall, wallO); }
      this.decorRoom(rm, H, T_, side, floor);
      if (vik) {
        [[x, z], [x + w, z], [x, z + d], [x + w, z + d], [x + side, z + d], [x + w - side, z + d]].forEach(([px, pz]) => { this.box(S, [0.2, 0.95, 0.2], [px, 0.5, pz], '#3a281b'); this.box(S, [0.26, 0.08, 0.26], [px, 0.98, pz], '#2a1c12'); });
        const cols = ['#9c2f2f', '#2f4f7c', '#c8a046', '#3f6b4a'];
        for (let sx = x + 1.2, i = 0; sx < x + w - 0.8; sx += 2.6, i++) {
          this.cyl(S, 0.26, 0.26, 0.05, [sx, 0.5, z + 0.17], cols[(i + Math.round(x)) % 4], { rot: [Math.PI / 2, 0, 0], seg: 14 });
          this.cyl(S, 0.07, 0.07, 0.06, [sx, 0.5, z + 0.2], '#8a8f96', { rot: [Math.PI / 2, 0, 0], seg: 8 });
        }
      }
      const mode = this.getAttribute('labels') || 'redesign';
      const name = vr && useNames ? vr[0] : rm.name;
      if (mode === 'current') {
        const el = document.createElement('div');
        const col = rm.kind === 'em-office' ? '#fdba74' : rm.kind === 'pantry' ? '#d6c7a1' : '#9fb0c3';
        el.style.cssText = `position:absolute;left:0;top:0;font-family:ui-monospace,"SF Mono","Cascadia Code",Menlo,Consolas,monospace;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;white-space:nowrap;text-shadow:0 1px 2px #000,0 0 6px #000;color:${col};line-height:1.3`;
        el.innerHTML = rm.name + (rm.subtitle ? `<div style="font-size:9px;letter-spacing:.5px;text-transform:none;opacity:.8">${rm.subtitle}</div>` : '');
        this.roomLabels.push({ el, p: new T.Vector3(x + 0.35, 0.62, z + 0.12) });
      } else this.decal(rm, name.replace(' · Worktrees', '').replace(' · You', ''));
    }

    decal(rm, text) {
      const D = this.th.decal;
      const t = D.upper ? text.toUpperCase() : text;
      const c = document.createElement('canvas'); const ctx = c.getContext('2d');
      ctx.font = D.font; const tw = [...t].reduce((a, ch) => a + ctx.measureText(ch).width + D.track, 0);
      c.width = Math.ceil(tw + 24); c.height = 92;
      ctx.font = D.font; ctx.fillStyle = rm.kind === 'em-office' ? D.em : D.color; ctx.textBaseline = 'middle';
      let px = 12; for (const ch of t) { ctx.fillText(ch, px, 48); px += ctx.measureText(ch).width + D.track; }
      if (rm.subtitle && this.theme === 'modern') {} // subtitle shown on hover card instead
      const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
      const hgt = 0.72, wid = Math.min(rm.w - 0.8, (c.width / c.height) * hgt);
      const m = new T.Mesh(new T.PlaneGeometry(wid, wid / (c.width / c.height)), new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.set(rm.x + 0.4 + wid / 2, 0.095, rm.z + rm.d - 1.15);
      m.renderOrder = 2; this.scene.add(m);
    }

    decorRoom(rm, H, T_, side, floor) {
      const S = this.scene, thm = this.theme, { x, z, w, d } = rm, top = 0.08 + H;
      if (thm === 'fantasy') {
        for (let px = x + 0.3; px < x + w - 0.1; px += 0.7) this.box(S, [0.24, 0.16, T_ + 0.02], [px, top + 0.08, z + T_ / 2], '#7d818b');
        for (let pz = z + 0.3; pz < z + d - 0.1; pz += 0.7) this.box(S, [T_ + 0.02, 0.16, 0.24], [x + T_ / 2, top + 0.08, pz], '#7d818b');
        const her = ['#1e3a8a', '#9b1c1c', '#b88a1e', '#1e3a8a'];
        for (let sx = x + 1.3, i = 0; sx < x + w - 0.8; sx += 2.8, i++) { this.box(S, [0.5, 0.75, 0.03], [sx, 0.5, z + T_ + 0.03], her[(i + Math.round(x)) % 4]); this.box(S, [0.5, 0.06, 0.035], [sx, 0.86, z + T_ + 0.03], '#d4a63a'); this.box(S, [0.12, 0.12, 0.035], [sx, 0.5, z + T_ + 0.05], '#d4a63a'); }
        if (rm.kind === 'em-office') this.box(S, [1.2, 0.012, d - 1.2], [x + w / 2, 0.085, z + d / 2 + 0.3], '#8b1e2a', { shadow: false });
      } else if (thm === 'renaissance') {
        [[x, z], [x + w, z], [x, z + d], [x + w, z + d], [x + side, z + d], [x + w - side, z + d]].forEach(([px, pz]) => { this.cyl(S, 0.11, 0.13, 0.85, [px, 0.5, pz], '#efe9de', { seg: 10 }); this.box(S, [0.32, 0.08, 0.32], [px, 0.96, pz], '#e2dccf'); this.box(S, [0.32, 0.08, 0.32], [px, 0.12, pz], '#e2dccf'); });
        if (floor === '#e4ddd0') { for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) if ((i + j) % 2) this.box(S, [0.98, 0.006, 0.98], [x + i + 0.5, 0.083, z + j + 0.5], '#6f6658', { shadow: false }); }
        else if (floor === '#b8693f') { for (let zz = z + 1; zz < z + d; zz += 1) this.box(S, [w - 0.2, 0.004, 0.025], [x + w / 2, 0.082, zz], '#8e4a2a', { shadow: false }); for (let xx = x + 1; xx < x + w; xx += 1) this.box(S, [0.025, 0.004, d - 0.2], [xx, 0.082, z + d / 2], '#8e4a2a', { shadow: false }); }
      } else if (thm === 'futuristic') {
        const c = rm.kind === 'em-office' ? '#ff4fd8' : '#22d3ee';
        const o = { emissive: c, ei: 1.6, shadow: false };
        this.box(S, [w - 0.3, 0.012, 0.04], [x + w / 2, 0.09, z + 0.2], c, o); this.box(S, [0.04, 0.012, d - 0.3], [x + 0.2, 0.09, z + d / 2], c, o); this.box(S, [0.04, 0.012, d - 0.3], [x + w - 0.2, 0.09, z + d / 2], c, o);
        this.box(S, [w, 0.03, 0.03], [x + w / 2, top, z + T_ / 2], c, o); this.box(S, [0.03, 0.03, d], [x + T_ / 2, top, z + d / 2], c, o); this.box(S, [0.03, 0.03, d], [x + w - T_ / 2, top, z + d / 2], c, o);
      }
    }

    fanFurniture(g, type) {
      const OAK = '#6d4c2f', OAK_D = '#4a3322', STONE = '#7a7e88', GOLD = '#d4a63a', CRIM = '#9b1c1c', ROY = '#1e3a8a';
      switch (type) {
        case 'desk':
          this.box(g, [1.6, 0.1, 0.8], [0, 0.7, 0], OAK); [-0.66, 0.66].forEach((x) => [-0.3, 0.3].forEach((zz) => this.box(g, [0.1, 0.66, 0.1], [x, 0.33, zz], OAK_D)));
          this.cyl(g, 0.09, 0.13, 0.1, [0, 0.8, 0.15], GOLD, { seg: 8 });
          this.ico(g, 0.2, [0, 1.02, 0.15], '#8fd8ff').material = this.mat('#9ad8ff', { emissive: '#7c5cff', ei: 0.9 });
          this.cyl(g, 0.03, 0.03, 0.16, [0.6, 0.83, -0.2], '#f5ead0', { seg: 6 }); this.cone(g, 0.03, 0.07, [0.6, 0.95, -0.2], '#ffcf6a', { emissive: '#ffb030', ei: 1.5 });
          this.box(g, [0.5, 0.06, 0.5], [0, 0.46, -1.1], OAK_D); this.box(g, [0.5, 0.9, 0.08], [0, 0.9, -1.34], OAK_D); this.box(g, [0.46, 0.05, 0.46], [0, 0.5, -1.1], CRIM); break;
        case 'plant': this.cyl(g, 0.03, 0.03, 1.4, [0, 0.7, 0], '#3a2a1a', { seg: 6 }); this.box(g, [0.36, 0.55, 0.02], [0.2, 1.1, 0], [ROY, CRIM][Math.round(g.position.x) % 2]); this.box(g, [0.36, 0.06, 0.025], [0.2, 0.86, 0], GOLD); this.ico(g, 0.05, [0, 1.42, 0], GOLD); break;
        case 'sofa': this.box(g, [1.8, 0.38, 0.55], [0, 0.21, 0], OAK); this.box(g, [1.7, 0.08, 0.5], [0, 0.44, 0], CRIM); this.box(g, [1.8, 0.5, 0.1], [0, 0.6, -0.25], OAK_D); break;
        case 'meeting-table':
          this.cyl(g, 1.0, 1.0, 0.1, [0, 0.72, 0], OAK, { seg: 20 }); this.cyl(g, 0.2, 0.3, 0.68, [0, 0.34, 0], OAK_D, { seg: 10 });
          for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; this.box(g, [0.38, 0.5, 0.38], [Math.cos(a) * 1.3, 0.25, Math.sin(a) * 1.3], OAK_D); }
          this.cyl(g, 0.25, 0.25, 0.02, [0, 0.78, 0], GOLD, { seg: 16 }); break;
        case 'whiteboard': this.box(g, [1.5, 1.0, 0.05], [0, 1.25, 0], ROY); this.box(g, [1.6, 0.06, 0.07], [0, 1.78, 0], GOLD); this.box(g, [0.5, 0.5, 0.01], [0, 1.25, 0.03], '#e9dcb8'); this.box(g, [0.06, 1.9, 0.06], [-0.75, 0.95, 0], OAK_D); this.box(g, [0.06, 1.9, 0.06], [0.75, 0.95, 0], OAK_D); break;
        case 'coffee-machine': this.box(g, [1.3, 0.85, 0.6], [0, 0.43, 0], OAK); [-0.35, 0.05, 0.45].forEach((x) => this.cyl(g, 0.16, 0.16, 0.36, [x, 1.05, 0], '#7a5233', { rot: [Math.PI / 2, 0, 0], seg: 10 })); this.cyl(g, 0.06, 0.05, 0.12, [0.35, 0.91, 0.18], '#8a8f96', { seg: 8 }); break;
        case 'bookshelf': { const BC = ['#4c1d95', '#0f766e', '#7f1d1d', '#a16207', '#1e3a8a']; this.box(g, [1.6, 2.0, 0.4], [0, 1.0, 0], '#4a3322'); [0.45, 0.95, 1.45].forEach((y, row) => { for (let i = 0; i < 7; i++) { const m = this.box(g, [0.15, 0.34, 0.3], [-0.6 + i * 0.2, y + 0.17, 0.06], BC[(i + row) % 5]); if ((i + row) % 6 === 0) m.material = this.mat('#a78bfa', { emissive: '#7c3aed', ei: 0.8 }); } }); break; }
        case 'rug': this.box(g, [2.4, 0.02, 1.6], [0, 0.01, 0], GOLD, { shadow: false }); this.box(g, [2.2, 0.022, 1.4], [0, 0.012, 0], CRIM, { shadow: false }); break;
        case 'lamp': { this.cyl(g, 0.16, 0.2, 0.08, [0, 0.1, 0], GOLD, { seg: 8 }); this.cyl(g, 0.03, 0.03, 1.3, [0, 0.75, 0], GOLD, { seg: 6 }); this.box(g, [0.6, 0.04, 0.04], [0, 1.4, 0], GOLD); [-0.28, 0, 0.28].forEach((x) => { this.cyl(g, 0.03, 0.03, 0.14, [x, 1.5, 0], '#f5ead0', { seg: 6 }); const f = this.cone(g, 0.035, 0.09, [x, 1.62, 0], '#ffcf6a', { emissive: '#ffb030', ei: 1.6 }); f.castShadow = false; }); const pl = new T.PointLight('#ffb050', 5, 6, 2); pl.position.set(0, 1.6, 0); g.add(pl); this.flames.push({ fl: g.children[g.children.length - 2], pl, ph: Math.random() * 9 }); break; }
        case 'server-rack': this.box(g, [0.75, 1.7, 0.45], [0, 0.85, 0], OAK_D); [0.5, 0.95, 1.4].forEach((y, r) => [-0.2, 0, 0.2].forEach((x, i) => { const c = ['#22c55e', '#a855f7', '#06b6d4', '#ef4444'][(i + r) % 4]; this.ico(g, 0.08, [x, y + 0.08, 0.26], c).material = this.mat(c, { emissive: c, ei: 0.9 }); })); break;
        case 'water-cooler': this.box(g, [0.36, 0.5, 0.24], [0, 0.85, 0], STONE); this.box(g, [0.3, 0.26, 0.28], [0, 1.25, 0], STONE); this.box(g, [0.06, 0.6, 0.06], [0, 0.3, 0], OAK_D); this.box(g, [0.5, 0.08, 0.3], [0, 0.04, 0], OAK_D); break;
        case 'arcade': this.box(g, [0.75, 0.6, 0.75], [0, 0.3, 0], OAK); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) this.box(g, [0.15, 0.02, 0.15], [-0.24 + i * 0.16, 0.61, -0.24 + j * 0.16], (i + j) % 2 ? '#e9dcb8' : '#2a1d12'); break;
      }
    }

    renFurniture(g, type) {
      const WAL = '#6a4527', WAL_D = '#4b2f1a', MARB = '#efe9de', TERRA = '#b8693f', OCH = '#c9973f', BRZ = '#8a6a2f';
      switch (type) {
        case 'desk':
          this.box(g, [1.5, 0.08, 0.8], [0, 0.72, 0], WAL, { rot: [-0.18, 0, 0] }); [-0.65, 0.65].forEach((x) => this.box(g, [0.08, 0.7, 0.7], [x, 0.35, 0], WAL_D));
          this.box(g, [0.05, 0.9, 0.05], [-0.2, 0.95, 0.25], WAL_D, { rot: [0.15, 0, 0] }); this.box(g, [0.05, 0.9, 0.05], [0.2, 0.95, 0.25], WAL_D, { rot: [0.15, 0, 0] });
          this.box(g, [0.62, 0.44, 0.03], [0, 1.15, 0.22], '#f1e6cc', { rot: [0.15, 0, 0] });
          [['#8c2d1a', -0.12, 1.2], ['#2f6b5a', 0.1, 1.08], ['#c9973f', 0.0, 1.28]].forEach(([c, x, y]) => this.box(g, [0.2, 0.06, 0.01], [x, y, 0.2], c, { rot: [0.15, 0, 0], shadow: false }));
          this.cyl(g, 0.22, 0.2, 0.42, [0, 0.21, -1.1], WAL_D, { seg: 10 }); this.cyl(g, 0.22, 0.22, 0.06, [0, 0.45, -1.1], '#8c2d1a', { seg: 10 }); break;
        case 'plant': this.cyl(g, 0.2, 0.14, 0.34, [0, 0.17, 0], TERRA, { seg: 10 }); this.cone(g, 0.18, 1.2, [0, 0.95, 0], '#3f5a34'); break;
        case 'sofa': this.box(g, [1.7, 0.5, 0.55], [0, 0.25, 0], WAL); this.box(g, [1.75, 0.06, 0.6], [0, 0.52, 0], WAL_D); this.box(g, [1.5, 0.08, 0.45], [0, 0.58, 0], '#2f6b5a'); break;
        case 'meeting-table': this.box(g, [2.6, 0.1, 1.1], [0, 0.72, 0], WAL); [-1.1, 1.1].forEach((x) => this.box(g, [0.14, 0.68, 0.9], [x, 0.34, 0], WAL_D)); [-0.7, 0, 0.7].forEach((x) => { this.box(g, [0.4, 0.45, 0.4], [x, 0.23, 0.85], WAL_D); this.box(g, [0.4, 0.45, 0.4], [x, 0.23, -0.85], WAL_D); }); this.box(g, [0.4, 0.08, 0.3], [-0.5, 0.81, 0.1], '#8c2d1a'); this.box(g, [0.35, 0.06, 0.28], [0.4, 0.8, -0.1], '#f1e6cc'); break;
        case 'whiteboard': this.box(g, [0.06, 1.9, 0.06], [-0.5, 0.95, -0.15], WAL_D, { rot: [0.15, 0, 0] }); this.box(g, [0.06, 1.9, 0.06], [0.5, 0.95, -0.15], WAL_D, { rot: [0.15, 0, 0] }); this.box(g, [0.06, 1.9, 0.06], [0, 0.9, -0.5], WAL_D, { rot: [-0.3, 0, 0] }); this.box(g, [1.3, 0.95, 0.04], [0, 1.3, -0.05], '#f1e6cc', { rot: [0.15, 0, 0] }); [[0.6, 1.5], [0.3, 1.3], [0.45, 1.12]].forEach(([wd, y], i) => this.box(g, [wd, 0.025, 0.01], [-0.2 + i * 0.12, y, 0.0], '#6b4a2b', { rot: [0.15, 0, 0], shadow: false })); break;
        case 'coffee-machine': this.box(g, [1.2, 0.8, 0.55], [0, 0.4, 0], WAL); this.cyl(g, 0.12, 0.08, 0.45, [-0.3, 1.02, 0], TERRA, { seg: 10 }); this.cyl(g, 0.1, 0.07, 0.38, [0.05, 0.99, 0], TERRA, { seg: 10 }); this.cyl(g, 0.06, 0.06, 0.18, [0.35, 0.89, 0], '#2f6b5a', { seg: 8 }); break;
        case 'bookshelf': { const BC = ['#7a3b1e', '#8c2d1a', '#e8dcc0', '#5a3d26', '#2f6b5a']; this.box(g, [1.6, 2.0, 0.4], [0, 1.0, 0], WAL_D); [0.45, 0.95, 1.45].forEach((y, row) => { for (let i = 0; i < 6; i++) this.box(g, [0.2, 0.36, 0.3], [-0.55 + i * 0.22, y + 0.18, 0.06], BC[(i + row * 2) % 5]); }); break; }
        case 'rug': this.box(g, [2.4, 0.02, 1.6], [0, 0.01, 0], OCH, { shadow: false }); this.box(g, [2.1, 0.022, 1.3], [0, 0.012, 0], '#8c2d1a', { shadow: false }); this.box(g, [0.6, 0.024, 0.6], [0, 0.014, 0], '#1e3a5a', { shadow: false, rot: [0, Math.PI / 4, 0] }); break;
        case 'lamp': { this.cyl(g, 0.14, 0.18, 0.1, [0, 0.12, 0], BRZ, { seg: 8 }); this.cyl(g, 0.025, 0.03, 1.4, [0, 0.85, 0], BRZ, { seg: 6 }); this.cyl(g, 0.12, 0.05, 0.1, [0, 1.58, 0], BRZ, { seg: 8 }); const f = this.cone(g, 0.05, 0.14, [0, 1.72, 0], '#ffcf6a', { emissive: '#ffb030', ei: 1.4 }); f.castShadow = false; const pl = new T.PointLight('#ffb060', 4, 6, 2); pl.position.set(0, 1.7, 0); g.add(pl); this.flames.push({ fl: f, pl, ph: Math.random() * 9 }); break; }
        case 'server-rack': { this.box(g, [0.08, 1.4, 0.08], [-0.35, 0.7, 0], WAL_D); this.box(g, [0.08, 1.4, 0.08], [0.35, 0.7, 0], WAL_D); this.box(g, [0.8, 0.08, 0.08], [0, 1.4, 0], WAL_D); this.box(g, [0.8, 0.08, 0.6], [0, 0.08, 0], WAL_D);
          [[0, 1.0, 0.3], [0.2, 0.6, 0.2], [-0.18, 0.55, 0.16]].forEach(([x, y, r], i) => { const gr = new T.Group(); gr.position.set(x, y, 0.05); const c = new T.Mesh(new T.CylinderGeometry(r, r, 0.05, 10), this.mat(BRZ)); c.rotation.x = Math.PI / 2; c.castShadow = true; gr.add(c); for (let k = 0; k < 8; k++) { const t = new T.Mesh(new T.BoxGeometry(0.05, 0.05, 0.05), this.mat(BRZ)); const a = (k / 8) * Math.PI * 2; t.position.set(Math.cos(a) * (r + 0.02), Math.sin(a) * (r + 0.02), 0); gr.add(t); } g.add(gr); this.spinners.push({ o: gr, s: (i % 2 ? -1 : 1) * (0.8 / r) * 0.3 }); }); break; }
        case 'water-cooler': this.cyl(g, 0.4, 0.45, 0.3, [0, 0.15, 0], MARB, { seg: 14 }); this.cyl(g, 0.34, 0.34, 0.02, [0, 0.3, 0], '#6fa8c8', { seg: 14 }); this.cyl(g, 0.06, 0.08, 0.6, [0, 0.6, 0], MARB, { seg: 8 }); this.cyl(g, 0.16, 0.12, 0.08, [0, 0.92, 0], MARB, { seg: 10 }); break;
        case 'arcade': this.cyl(g, 0.05, 0.12, 0.8, [0, 0.4, 0], WAL_D, { seg: 6 }); this.box(g, [0.04, 0.6, 0.04], [0, 1.05, 0], BRZ, { rot: [0, 0, 0.4] }); { const s = new T.Mesh(new T.IcosahedronGeometry(0.3, 1), this.mat('#3f6f8f', { flat: true })); s.position.set(0, 1.1, 0); s.castShadow = true; g.add(s); this.ico(g, 0.12, [0.16, 1.2, 0.18], OCH); } break;
      }
    }

    futFurniture(g, type) {
      const WHITE = '#dfe8f5', DARK = '#151b2e', CY = '#22d3ee', MAG = '#ff4fd8', LIME = '#a3ff4f';
      const glow = (c, ei = 1.4) => ({ emissive: c, ei, shadow: false });
      switch (type) {
        case 'desk': {
          const top = this.box(g, [1.6, 0.05, 0.8], [0, 0.72, 0], '#9ad8ff'); top.material = this._glassTop = this._glassTop || new T.MeshStandardMaterial({ color: '#9ad8ff', transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.3 });
          this.box(g, [1.6, 0.02, 0.02], [0, 0.745, 0.4], CY, glow(CY)); this.box(g, [0.1, 0.7, 0.6], [0, 0.35, 0], DARK);
          const scr = new T.Mesh(new T.PlaneGeometry(0.8, 0.45), new T.MeshBasicMaterial({ color: '#5fe9ff', transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false })); scr.position.set(0, 1.12, 0.2); g.add(scr);
          this.box(g, [0.8, 0.015, 0.01], [0, 0.9, 0.2], CY, glow(CY)); this.box(g, [0.3, 0.012, 0.01], [-0.15, 1.2, 0.195], '#ffffff', glow('#ffffff', 0.8)); this.box(g, [0.45, 0.012, 0.01], [0.05, 1.08, 0.195], '#ffffff', glow('#ffffff', 0.8));
          this.box(g, [0.55, 0.1, 0.5], [0, 0.48, -1.1], WHITE); this.box(g, [0.55, 0.6, 0.1], [0, 0.8, -1.35], WHITE); this.box(g, [0.56, 0.02, 0.02], [0, 1.1, -1.35], MAG, glow(MAG)); this.cyl(g, 0.05, 0.12, 0.42, [0, 0.21, -1.1], DARK, { seg: 8 }); break; }
        case 'plant': { this.box(g, [0.4, 0.3, 0.4], [0, 0.15, 0], WHITE); const tube = this.cyl(g, 0.15, 0.15, 0.7, [0, 0.65, 0], '#9ad8ff'); tube.material = this._glassTop || this.mat('#9ad8ff', { opacity: 0.4 }); this.ico(g, 0.1, [0, 0.55, 0], '#4ade80').material = this.mat('#4ade80', { emissive: LIME, ei: 0.6 }); this.ico(g, 0.09, [0.02, 0.75, 0.03], '#4ade80').material = this.mat('#4ade80', { emissive: LIME, ei: 0.6 }); this.box(g, [0.42, 0.02, 0.42], [0, 1.0, 0], LIME, glow(LIME)); break; }
        case 'sofa': this.box(g, [1.8, 0.35, 0.8], [0, 0.22, 0], WHITE); this.box(g, [1.8, 0.4, 0.2], [0, 0.55, -0.3], WHITE); this.box(g, [1.8, 0.02, 0.02], [0, 0.05, 0.41], MAG, glow(MAG)); break;
        case 'meeting-table': { this.cyl(g, 0.9, 0.9, 0.08, [0, 0.72, 0], DARK, { seg: 24 }); this.cyl(g, 0.3, 0.4, 0.68, [0, 0.34, 0], DARK, { seg: 12 }); const r = new T.Mesh(new T.TorusGeometry(0.88, 0.02, 6, 32), this.mat(CY, glow(CY))); r.rotation.x = Math.PI / 2; r.position.y = 0.77; g.add(r); const holo = new T.Mesh(new T.IcosahedronGeometry(0.28, 0), new T.MeshBasicMaterial({ color: CY, wireframe: true, transparent: true, opacity: 0.8 })); holo.position.y = 1.25; g.add(holo); this.spinners.push({ o: holo, s: 0.6, axis: 'y' }); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; this.box(g, [0.36, 0.45, 0.36], [Math.cos(a) * 1.25, 0.23, Math.sin(a) * 1.25], WHITE); } break; }
        case 'whiteboard': { const p = new T.Mesh(new T.PlaneGeometry(1.5, 0.9), new T.MeshBasicMaterial({ color: '#5fe9ff', transparent: true, opacity: 0.35, side: T.DoubleSide, depthWrite: false })); p.position.set(0, 1.35, 0); g.add(p); this.box(g, [1.52, 0.02, 0.02], [0, 0.9, 0], CY, glow(CY)); this.box(g, [1.52, 0.02, 0.02], [0, 1.8, 0], CY, glow(CY)); this.box(g, [0.5, 0.06, 0.3], [0, 0.03, 0], DARK); this.box(g, [0.04, 0.85, 0.04], [0, 0.45, 0], DARK); break; }
        case 'coffee-machine': this.box(g, [1.2, 0.9, 0.6], [0, 0.45, 0], WHITE); this.box(g, [0.4, 0.5, 0.35], [-0.25, 1.15, 0], DARK); this.box(g, [0.3, 0.06, 0.01], [-0.25, 1.25, 0.18], LIME, glow(LIME)); this.box(g, [1.2, 0.02, 0.02], [0, 0.88, 0.3], LIME, glow(LIME)); break;
        case 'bookshelf': this.box(g, [1.6, 2.0, 0.4], [0, 1.0, 0], DARK); [0.4, 0.75, 1.1, 1.45, 1.8].forEach((y, i) => this.box(g, [1.4, 0.04, 0.01], [0, y, 0.205], i % 2 ? MAG : CY, glow(i % 2 ? MAG : CY, 1.2))); break;
        case 'rug': { const r = new T.Mesh(new T.RingGeometry(0.8, 0.86, 40), this.mat(CY, glow(CY, 1.2))); r.rotation.x = -Math.PI / 2; r.position.y = 0.015; g.add(r); const r2 = new T.Mesh(new T.RingGeometry(0.5, 0.52, 40), this.mat(MAG, glow(MAG, 1.2))); r2.rotation.x = -Math.PI / 2; r2.position.y = 0.015; g.add(r2); break; }
        case 'lamp': { this.cyl(g, 0.12, 0.14, 0.06, [0, 0.05, 0], DARK, { seg: 10 }); const p = this.cyl(g, 0.05, 0.05, 1.8, [0, 0.95, 0], CY, glow(CY, 2)); p.castShadow = false; const pl = new T.PointLight('#5fe9ff', 4, 6, 2); pl.position.set(0, 1.2, 0); g.add(pl); break; }
        case 'server-rack': { this.cyl(g, 0.38, 0.38, 1.9, [0, 0.95, 0], DARK, { seg: 12 }); [0.4, 0.8, 1.2, 1.6].forEach((y) => { const b = this.cyl(g, 0.39, 0.39, 0.04, [0, y, 0], MAG, glow(MAG, 1.4)); b.castShadow = false; }); break; }
        case 'water-cooler': { const d = new T.Group(); d.position.y = 1.2; this.box(d, [0.3, 0.1, 0.3], [0, 0, 0], WHITE); [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].forEach(([x, zz]) => this.cyl(d, 0.09, 0.09, 0.02, [x, 0.04, zz], CY, glow(CY))); g.add(d); this.spinners.push({ o: d, bob: true }); break; }
        case 'arcade': { const r = new T.Mesh(new T.TorusGeometry(0.45, 0.04, 8, 24), this.mat(WHITE)); r.position.y = 1.0; g.add(r); const r2 = new T.Mesh(new T.TorusGeometry(0.45, 0.012, 6, 24), this.mat(MAG, glow(MAG))); r2.position.y = 1.0; r2.rotation.y = Math.PI / 2; g.add(r2); this.spinners.push({ o: r2, s: 0.8, axis: 'y' }); this.cyl(g, 0.5, 0.5, 0.04, [0, 0.02, 0], DARK, { seg: 16 }); break; }
      }
    }

    addSnow() {
      const n = 700, L = this.layout, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { pos[i * 3] = -12 + Math.random() * (L.width + 24); pos[i * 3 + 1] = Math.random() * 16; pos[i * 3 + 2] = -12 + Math.random() * (L.depth + 24); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3));
      this.snow = new T.Points(g, new T.PointsMaterial({ color: '#f2f6fa', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.75, depthWrite: false }));
      this.scene.add(this.snow);
    }

    pine(g) {
      this.cyl(g, 0.06, 0.08, 0.3, [0, 0.15, 0], '#5a3d26', { seg: 6 });
      this.cone(g, 0.34, 0.55, [0, 0.5, 0], '#2f5d45');
      this.cone(g, 0.25, 0.45, [0, 0.82, 0], '#3a6e52');
      this.cone(g, 0.1, 0.16, [0, 1.08, 0], '#e8eef3');
    }

    // -------------------------------------------------------------- furniture (modern = Furniture.tsx)
    modFurniture(g, type, color) {
      const WOOD = '#8b6a4f', DARK = '#2b3240', METAL = '#6b7280';
      switch (type) {
        case 'desk':
          this.box(g, [1.6, 0.06, 0.8], [0, 0.72, 0], WOOD);
          [-0.72, 0.72].forEach((x) => this.box(g, [0.06, 0.7, 0.7], [x, 0.35, 0], DARK));
          this.box(g, [0.72, 0.42, 0.04], [0, 1.04, 0.18], '#1f2937');
          this.box(g, [0.64, 0.34, 0.01], [0, 1.04, 0.155], '#93c5fd', { emissive: '#60a5fa', ei: 0.6, shadow: false });
          this.box(g, [0.08, 0.2, 0.06], [0, 0.84, 0.2], '#1f2937');
          this.box(g, [0.5, 0.02, 0.16], [0, 0.76, -0.14], '#d1d5db');
          this.box(g, [0.5, 0.08, 0.5], [0, 0.48, -1.1], '#374151');
          this.box(g, [0.5, 0.55, 0.08], [0, 0.78, -1.34], '#374151');
          this.cyl(g, 0.04, 0.04, 0.44, [0, 0.22, -1.1], METAL); break;
        case 'plant':
          this.cyl(g, 0.2, 0.15, 0.36, [0, 0.18, 0], '#b45309'); this.ico(g, 0.3, [0, 0.62, 0], '#22c55e'); this.ico(g, 0.2, [0.12, 0.85, 0.05], '#4ade80'); break;
        case 'sofa': { const c = color || '#475569'; this.box(g, [1.8, 0.4, 0.8], [0, 0.25, 0], c); this.box(g, [1.8, 0.5, 0.2], [0, 0.6, -0.3], c); [-0.85, 0.85].forEach((x) => this.box(g, [0.16, 0.55, 0.8], [x, 0.33, 0], c)); break; }
        case 'meeting-table':
          this.box(g, [2.4, 0.06, 1.2], [0, 0.72, 0], WOOD); this.box(g, [0.2, 0.7, 0.8], [-0.9, 0.35, 0], DARK); this.box(g, [0.2, 0.7, 0.8], [0.9, 0.35, 0], DARK);
          [-0.7, 0, 0.7].forEach((x) => { this.box(g, [0.45, 0.45, 0.45], [x, 0.23, 0.85], '#334155'); this.box(g, [0.45, 0.45, 0.45], [x, 0.23, -0.85], '#334155'); }); break;
        case 'whiteboard':
          this.box(g, [1.6, 1.0, 0.05], [0, 1.3, 0], '#f8fafc', { emissive: '#f1f5f9', ei: 0.15 });
          this.box(g, [0.5, 0.04, 0.01], [-0.3, 1.5, 0.03], '#2563eb', { shadow: false }); this.box(g, [0.7, 0.04, 0.01], [0.1, 1.35, 0.03], '#dc2626', { shadow: false }); this.box(g, [0.4, 0.04, 0.01], [-0.2, 1.2, 0.03], '#16a34a', { shadow: false });
          [-0.7, 0.7].forEach((x) => this.box(g, [0.05, 1.8, 0.05], [x, 0.9, 0], METAL)); break;
        case 'coffee-machine':
          this.box(g, [1.2, 0.9, 0.6], [0, 0.45, 0], '#e5e7eb'); this.box(g, [0.4, 0.5, 0.35], [-0.25, 1.15, 0], '#111827'); this.box(g, [0.08, 0.06, 0.01], [-0.25, 1.25, 0.18], '#ef4444', { emissive: '#ef4444', shadow: false });
          this.cyl(g, 0.05, 0.05, 0.1, [0.2, 0.95, 0.05], '#f8fafc'); this.cyl(g, 0.05, 0.05, 0.1, [0.38, 0.95, -0.05], '#fde68a'); break;
        case 'bookshelf': {
          const BC = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#f97316', '#06b6d4'];
          this.box(g, [1.6, 2.0, 0.4], [0, 1.0, 0], '#7c5a3c');
          [0.45, 0.95, 1.45].forEach((y, row) => { for (let i = 0; i < 7; i++) this.box(g, [0.14, 0.32 + ((i + row) % 3) * 0.04, 0.3], [-0.6 + i * 0.2, y + 0.17, 0.06], BC[(i + row * 2) % 7]); }); break;
        }
        case 'rug': this.box(g, [2.4, 0.02, 1.6], [0, 0.01, 0], color || '#7c2d12', { shadow: false }); this.box(g, [2.0, 0.022, 1.2], [0, 0.012, 0], '#9a3412', { shadow: false }); break;
        case 'lamp': this.cyl(g, 0.18, 0.18, 0.04, [0, 0.1, 0], DARK); this.cyl(g, 0.025, 0.025, 1.5, [0, 0.85, 0], METAL); this.cyl(g, 0.12, 0.22, 0.25, [0, 1.65, 0], '#fef3c7', { emissive: '#fde68a' }); break;
        case 'server-rack': this.box(g, [0.7, 1.9, 0.9], [0, 0.95, 0], '#111827'); [0.4, 0.7, 1.0, 1.3, 1.6].forEach((y) => this.box(g, [0.5, 0.04, 0.01], [0, y, 0.455], '#22c55e', { emissive: '#22c55e', shadow: false })); break;
        case 'water-cooler': this.box(g, [0.4, 0.9, 0.4], [0, 0.45, 0], '#e5e7eb'); this.cyl(g, 0.17, 0.17, 0.45, [0, 1.13, 0], '#93c5fd'); break;
        case 'arcade': this.box(g, [0.7, 1.8, 0.7], [0, 0.9, 0], '#4c1d95'); this.box(g, [0.55, 0.45, 0.02], [0, 1.35, 0.36], '#22d3ee', { emissive: '#22d3ee', ei: 0.8, shadow: false }); this.box(g, [0.6, 0.06, 0.3], [0, 0.98, 0.45], '#111827'); break;
      }
    }

    // -------------------------------------------------------------- furniture (vikings swap list)
    vikFurniture(g, type) {
      const OAK = '#6b4a2f', OAK_D = '#4a3322', OAK_M = '#5a3d26', IRON = '#3a3d42', STONE = '#6b737c', EMBER = '#ff8a3d', FUR = '#cbbfa6';
      switch (type) {
        case 'desk': // carved workbench + glowing rune tablet
          this.box(g, [1.6, 0.1, 0.8], [0, 0.7, 0], OAK);
          [-0.64, 0.64].forEach((x) => this.box(g, [0.16, 0.66, 0.62], [x, 0.33, 0], OAK_D));
          this.box(g, [0.62, 0.5, 0.08], [0, 1.02, 0.22], '#5d6670');
          [-0.16, 0, 0.16].forEach((x, i) => this.box(g, [0.05, 0.22 + i * 0.06, 0.01], [x, 1.0, 0.175], EMBER, { emissive: '#ff6a1a', ei: 1.1, shadow: false }));
          this.box(g, [0.42, 0.035, 0.01], [0, 1.18, 0.175], EMBER, { emissive: '#ff6a1a', ei: 1.1, shadow: false });
          this.cyl(g, 0.05, 0.05, 0.12, [0.55, 0.81, -0.15], '#b08d57', { seg: 8 });
          this.cyl(g, 0.22, 0.24, 0.42, [0, 0.21, -1.1], OAK_M, { seg: 10 });
          this.box(g, [0.46, 0.04, 0.46], [0, 0.44, -1.1], FUR); break;
        case 'plant': this.pine(g); break;
        case 'sofa': // fur-covered bench
          this.box(g, [1.8, 0.34, 0.6], [0, 0.19, 0], OAK_M); this.box(g, [1.7, 0.12, 0.64], [0, 0.42, 0], FUR); this.box(g, [1.7, 0.42, 0.12], [0, 0.6, -0.28], '#a89878'); break;
        case 'meeting-table': // long feast table
          this.box(g, [2.6, 0.1, 1.0], [0, 0.72, 0], OAK); [-1.0, 1.0].forEach((x) => this.box(g, [0.16, 0.68, 0.8], [x, 0.34, 0], OAK_D));
          [-0.8, 0.8].forEach((zz) => { this.box(g, [2.4, 0.1, 0.34], [0, 0.42, zz], OAK_M); [-0.9, 0.9].forEach((x) => this.box(g, [0.1, 0.38, 0.28], [x, 0.19, zz], OAK_D)); });
          [[-0.8, 0.2], [-0.2, -0.25], [0.5, 0.25], [0.9, -0.2]].forEach(([x, zz]) => this.cyl(g, 0.05, 0.04, 0.14, [x, 0.84, zz], '#b08d57', { seg: 8 }));
          this.cyl(g, 0.22, 0.22, 0.03, [0.1, 0.78, 0], '#8a8f96', { seg: 12 }); this.ico(g, 0.14, [0.1, 0.88, 0], '#8a4b2a'); break;
        case 'whiteboard': // standing runestone
          this.box(g, [0.85, 1.5, 0.3], [0, 0.75, 0], STONE); this.box(g, [0.6, 0.35, 0.28], [0, 1.65, 0], STONE);
          this.box(g, [0.05, 1.1, 0.01], [-0.25, 0.95, 0.155], EMBER, { emissive: '#ff6a1a', ei: 0.9, shadow: false });
          this.box(g, [0.05, 1.1, 0.01], [0.25, 0.95, 0.155], EMBER, { emissive: '#ff6a1a', ei: 0.9, shadow: false });
          [0.6, 0.9, 1.2].forEach((y) => this.box(g, [0.3, 0.04, 0.01], [0, y, 0.155], EMBER, { emissive: '#ff6a1a', ei: 0.9, shadow: false })); break;
        case 'coffee-machine': // mead barrels
          [[-0.35, 0], [0.25, 0]].forEach(([x, zz]) => { this.cyl(g, 0.24, 0.24, 0.62, [x, 0.31, zz], '#7a5233', { seg: 12 }); [0.12, 0.5].forEach((y) => this.cyl(g, 0.25, 0.25, 0.04, [x, y, zz], IRON, { seg: 12 })); });
          this.cyl(g, 0.2, 0.2, 0.5, [-0.05, 0.86, 0], '#7a5233', { rot: [0, 0, Math.PI / 2], seg: 12 });
          this.cone(g, 0.05, 0.22, [0.25, 0.73, 0.05], '#e8dcc0'); break;
        case 'bookshelf': // saga scroll rack
          this.box(g, [1.6, 1.8, 0.4], [0, 0.9, 0], OAK_M);
          [0.45, 0.95, 1.45].forEach((y) => [-0.5, 0, 0.5].forEach((x, i) => { this.cyl(g, 0.07, 0.07, 0.38, [x, y, 0.16], i === 1 ? '#d9c9a3' : '#e8dcc0', { rot: [0, 0, Math.PI / 2], seg: 8 }); this.cyl(g, 0.07, 0.07, 0.38, [x, y + 0.15, 0.16], '#cdbb92', { rot: [0, 0, Math.PI / 2], seg: 8 }); })); break;
        case 'rug': // bear pelt
          this.box(g, [2.1, 0.025, 1.3], [0, 0.012, 0], '#5a3a24', { shadow: false }); this.box(g, [0.5, 0.1, 0.42], [1.25, 0.05, 0], '#4a2e1c');
          [[-0.9, 0.75], [-0.9, -0.75], [0.8, 0.75], [0.8, -0.75]].forEach(([x, zz]) => this.box(g, [0.3, 0.02, 0.3], [x, 0.012, zz], '#5a3a24', { shadow: false })); break;
        case 'lamp': { // iron brazier
          this.cyl(g, 0.04, 0.06, 0.85, [0, 0.43, 0], IRON, { seg: 6 }); this.cyl(g, 0.3, 0.16, 0.2, [0, 0.95, 0], '#2b2b2b', { seg: 10 });
          const fl = this.cone(g, 0.2, 0.42, [0, 1.25, 0], '#ffb066', { emissive: '#ff6a1a', ei: 1.4 }); fl.castShadow = false;
          const pl = new T.PointLight('#ff8a3d', 6, 7, 2); pl.position.set(0, 1.4, 0); g.add(pl); this.flames.push({ fl, pl, ph: Math.random() * 9 }); break;
        }
        case 'server-rack': // anvil and forge
          this.box(g, [0.8, 0.7, 0.9], [0, 0.35, 0], '#4d5259'); this.box(g, [0.62, 0.05, 0.7], [0, 0.72, 0], '#ff5a1a', { emissive: '#ff4a10', ei: 1.3, shadow: false });
          this.box(g, [0.38, 1.3, 0.38], [0, 1.2, -0.25], '#3e4247');
          this.box(g, [0.2, 0.32, 0.2], [0, 0.16, 0.75], '#2a2d31'); this.box(g, [0.5, 0.12, 0.22], [0, 0.38, 0.75], '#2a2d31'); break;
        case 'water-cooler': this.cyl(g, 0.22, 0.2, 0.7, [0, 0.35, 0], OAK, { seg: 12 }); this.cyl(g, 0.2, 0.2, 0.02, [0, 0.7, 0], '#5b8fb0', { seg: 12 }); this.cyl(g, 0.23, 0.23, 0.04, [0, 0.5, 0], IRON, { seg: 12 }); break;
        case 'arcade': // hnefatafl board
          this.box(g, [0.75, 0.58, 0.75], [0, 0.29, 0], OAK_M); this.box(g, [0.66, 0.04, 0.66], [0, 0.6, 0], '#c8a46a');
          for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if ((i * j === 0) && !(i === 0 && j === 0)) this.cyl(g, 0.035, 0.035, 0.08, [i * 0.12, 0.66, j * 0.12], Math.abs(i + j) > 1 ? '#2a2a2a' : '#e8e2d0', { seg: 6 });
          this.cyl(g, 0.045, 0.045, 0.12, [0, 0.68, 0], '#d4a63a', { seg: 6 }); break;
      }
    }

    // -------------------------------------------------------------- people
    buildPeople() {
      const L = this.layout, th = this.th, vik = this.theme === 'vikings';
      const sc = SCENARIOS[this.getAttribute('scenario')] || SCENARIOS.busy;
      const desks = new Map();
      for (const it of L.furniture) { if (it.type !== 'desk') continue; const r = roomAt(L, it.x, it.z); if (!r) continue; (desks.get(r.id) || desks.set(r.id, []).get(r.id)).push(it); }
      for (const l of desks.values()) l.sort((a, b) => a.x - b.x || a.z - b.z);
      const roomFor = (role) => L.rooms.find((r) => r.roles.includes(role));
      this.people = [];
      const em = desks.get('em-office').shift();
      const waitN = sc.waiting.length;
      this.addPerson({ key: 'em', isEm: true, name: 'You', status: waitN ? 'waiting' : 'working', badge: waitN, bubble: waitN ? `${waitN} items from this floor` : '', avatar: { shirt: '#fb923c', hair: '#1f2937', acc: 'crown' }, seat: deskSeat(em) });
      const live = new Set();
      for (const a of sc.agents) {
        const R = ROLES[a.role]; const d = desks.get(roomFor(a.role).id).shift(); live.add(a.role);
        this.addPerson({ ...a, name: a.name || (vik && false ? VIKING_NAMES[a.role] : R.name), avatar: { shirt: COLOR_HEX[R.color], hair: R.hair, acc: R.acc }, seat: deskSeat(d) });
      }
      Object.keys(ROLES).sort().forEach((role) => {
        if (live.has(role)) return; const rm = roomFor(role); const d = rm && desks.get(rm.id)?.shift(); if (!d) return; const R = ROLES[role];
        this.addPerson({ key: 'idle:' + role, role, name: R.name, status: 'absent', dim: true, avatar: { shirt: COLOR_HEX[R.color], hair: R.hair, acc: R.acc }, seat: deskSeat(d) });
      });
      this.links = [];
      const keys = new Set(this.people.map((p) => p.key));
      for (const a of sc.agents) if (a.parent && keys.has(a.parent)) this.links.push({ from: a.parent, to: a.key, kind: 'deleg' });
      for (const k of sc.waiting) this.links.push({ from: k, to: 'em', kind: 'wait' });
      this.buildOverlays();
    }

    addPerson(p) {
      const th = this.th, vik = this.theme === 'vikings';
      const op = p.dim ? 0.32 : 1;
      const m = (c) => this.mat(c, { opacity: op });
      const root = new T.Group(); root.position.set(p.seat.x, 0.08, p.seat.z); root.rotation.y = p.seat.facing;
      const hit = new T.Mesh(new T.BoxGeometry(0.8, 1.9, 0.8), new T.MeshBasicMaterial({ visible: false })); hit.position.y = 0.9; hit.userData.key = p.key; root.add(hit);
      const sel = this.getAttribute('selected') === p.key;
      const fut = this.theme === 'futuristic';
      const ring = new T.Mesh(fut ? new T.CircleGeometry(sel ? 0.6 : 0.52, 32) : new T.RingGeometry(0.36, sel ? 0.52 : 0.44, 32), new T.MeshBasicMaterial({ color: p.dim ? th.status.absent : th.status[p.status] || th.status.idle, transparent: true, opacity: p.dim ? 0.4 : fut ? 0.55 : 0.95, blending: fut ? T.AdditiveBlending : T.NormalBlending, depthWrite: !fut }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.015; root.add(ring);
      const body = new T.Group(); root.add(body);
      const thm = this.theme;
      const pants = { vikings: '#4a3b2c', fantasy: '#3a3a44', renaissance: '#6b3a2a', futuristic: '#1b2238' }[thm] || '#334155', skin = '#e8b48a', shirt = thm === 'futuristic' ? new T.Color(p.avatar.shirt).lerp(new T.Color('#0b1020'), 0.45).getStyle() : p.avatar.shirt;
      const hair = vik ? ({ '#1f2937': '#3a2a1c', '#9ca3af': '#d9d4c8', '#a16207': '#c9a25a' }[p.avatar.hair] || '#a5582e') : p.avatar.hair;
      const B = (g, s, pos, c) => { const me = new T.Mesh(new T.BoxGeometry(...s), m(c)); me.position.set(...pos); me.castShadow = true; g.add(me); return me; };
      const leg = (x) => { const g = new T.Group(); g.position.set(x, 0.5, 0); B(g, [0.15, 0.5, 0.17], [0, -0.25, 0], pants); body.add(g); return g; };
      const legL = leg(-0.11), legR = leg(0.11);
      B(body, [0.46, 0.52, 0.27], [0, 0.76, 0], shirt);
      const arm = (x) => { const g = new T.Group(); g.position.set(x, 0.98, 0); B(g, [0.13, 0.48, 0.15], [0, -0.22, 0], shirt); B(g, [0.12, 0.1, 0.13], [0, -0.49, 0], skin); body.add(g); return g; };
      const armL = arm(-0.3), armR = arm(0.3);
      const head = new T.Group(); head.position.set(0, 1.22, 0); body.add(head);
      B(head, [0.36, 0.36, 0.34], [0, 0, 0], skin); B(head, [0.38, 0.1, 0.36], [0, 0.2, 0], hair); B(head, [0.38, 0.26, 0.08], [0, 0.06, -0.15], hair);
      B(head, [0.055, 0.07, 0.01], [-0.08, 0.02, 0.172], '#1f2937'); B(head, [0.055, 0.07, 0.01], [0.08, 0.02, 0.172], '#1f2937');
      let acc = p.avatar.acc;
      if (thm === 'fantasy' || thm === 'renaissance' || thm === 'futuristic') { this.themedLook(p, thm, acc, body, head, B, op, shirt); }
      else if (!vik) {
        if (acc === 'glasses') { B(head, [0.13, 0.09, 0.02], [-0.085, 0.03, 0.18], '#111827'); B(head, [0.13, 0.09, 0.02], [0.085, 0.03, 0.18], '#111827'); }
        if (acc === 'headset') { B(head, [0.42, 0.05, 0.06], [0, 0.24, 0], '#111827'); B(head, [0.06, 0.14, 0.12], [-0.2, 0, 0], '#111827'); B(head, [0.06, 0.14, 0.12], [0.2, 0, 0], '#111827'); B(head, [0.03, 0.03, 0.16], [-0.17, -0.08, 0.1], '#111827'); }
        if (acc === 'cap') { B(head, [0.4, 0.1, 0.38], [0, 0.22, 0], '#1d4ed8'); B(head, [0.36, 0.03, 0.18], [0, 0.18, 0.26], '#1d4ed8'); }
        if (acc === 'beanie') B(head, [0.4, 0.16, 0.38], [0, 0.24, 0], '#be185d');
        if (acc === 'crown') { const c = this.mat('#facc15', { emissive: '#ca8a04', ei: 0.4, opacity: op }); const me = new T.Mesh(new T.BoxGeometry(0.34, 0.08, 0.34), c); me.position.set(0, 0.3, 0); head.add(me); [-0.12, 0, 0.12].forEach((x) => B(head, [0.06, 0.1, 0.06], [x, 0.38, 0.14], '#facc15')); }
        if (acc === 'tie') B(body, [0.07, 0.32, 0.02], [0, 0.78, 0.14], '#7f1d1d');
      } else {
        // braids, beard, fur cloak, round shield on the back
        B(head, [0.07, 0.3, 0.07], [-0.2, -0.1, -0.05], hair); B(head, [0.07, 0.3, 0.07], [0.2, -0.1, -0.05], hair);
        if (['tie', 'headset', 'cap', 'crown'].includes(acc)) B(head, [0.3, 0.16, 0.06], [0, -0.14, 0.18], hair);
        B(body, [0.52, 0.12, 0.32], [0, 1.0, 0], '#8a7560'); B(body, [0.5, 0.6, 0.06], [0, 0.72, -0.16], '#6e5c48');
        const sh = new T.Mesh(new T.CylinderGeometry(0.27, 0.27, 0.05, 14), m(shirt)); sh.rotation.x = Math.PI / 2; sh.position.set(0, 0.78, -0.22); body.add(sh);
        const boss = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 0.06, 8), m('#8a8f96')); boss.rotation.x = Math.PI / 2; boss.position.set(0, 0.78, -0.25); body.add(boss);
        if (acc === 'cap' || acc === 'glasses') { B(head, [0.4, 0.14, 0.38], [0, 0.22, 0], '#7b8188'); B(head, [0.04, 0.14, 0.04], [0, 0.08, 0.19], '#7b8188'); } // helmet
        if (acc === 'beanie') B(head, [0.42, 0.18, 0.4], [0, 0.23, 0], '#a89878'); // fur hood
        if (acc === 'headset') { const h = this.cone(head, 0.05, 0.3, [0.24, 0.12, 0], '#e8dcc0'); h.rotation.z = -0.6; h.material = m('#e8dcc0'); } // horn
        if (acc === 'tie') B(body, [0.3, 0.05, 0.3], [0, 1.05, 0.02], '#d4a63a'); // torc
        if (acc === 'crown') { const c = this.mat('#d4a63a', { emissive: '#a5741a', ei: 0.4, opacity: op }); const me = new T.Mesh(new T.BoxGeometry(0.4, 0.05, 0.38), c); me.position.set(0, 0.2, 0); head.add(me); B(head, [0.06, 0.06, 0.02], [0, 0.22, 0.19], '#ff8a3d'); } // circlet
      }
      const alert = new T.Group(); alert.visible = false; root.add(alert);
      const ac = th.status.waiting;
      this.box(alert, [0.09, 0.26, 0.09], [0, 0.12, 0], ac, { emissive: ac, ei: 0.7, shadow: false }); this.box(alert, [0.09, 0.09, 0.09], [0, -0.1, 0], ac, { emissive: ac, ei: 0.7, shadow: false });
      this.scene.add(root);
      this.people.push({ ...p, root, hit, ring, body, legL, legR, armL, armR, head, alert, phase: Math.random() * 6, sel, pos: new T.Vector3(p.seat.x, 0.08, p.seat.z) });
    }

    themedLook(p, thm, acc, body, head, B, op, shirt) {
      const m = (c, o = {}) => this.mat(c, { ...o, opacity: op });
      const isRev = p.role === 'code-reviewer' || p.role === 'security-reviewer';
      if (thm === 'fantasy') {
        B(body, [0.3, 0.42, 0.02], [0, 0.74, 0.145], '#e9dcb8'); B(body, [0.08, 0.42, 0.025], [0, 0.74, 0.15], shirt);
        if (isRev || acc === 'glasses') { B(body, [0.5, 0.5, 0.3], [0, 0.3, 0], shirt); const hat = new T.Mesh(new T.ConeGeometry(0.24, 0.55, 8), m(new T.Color(shirt).lerp(new T.Color('#1a1030'), 0.5).getStyle(), { flat: true })); hat.position.set(0, 0.5, 0); hat.castShadow = true; head.add(hat); B(head, [0.52, 0.03, 0.5], [0, 0.24, 0], '#2a1d3a'); }
        else if (acc === 'cap' || acc === 'headset') { B(head, [0.4, 0.4, 0.38], [0, 0.04, 0], '#9aa0a8'); B(head, [0.3, 0.04, 0.02], [0, 0.03, 0.2], '#1a1a1a'); if (acc === 'headset') B(head, [0.04, 0.2, 0.18], [0, 0.32, 0], '#9b1c1c'); }
        else if (acc === 'beanie') B(head, [0.42, 0.2, 0.4], [0, 0.2, -0.02], '#4a3b5a');
        else if (acc === 'crown' || acc === 'tie') { const c = this.mat('#d4a63a', { emissive: '#a5741a', ei: 0.4, opacity: op }); const me = new T.Mesh(new T.BoxGeometry(0.36, 0.08, 0.36), c); me.position.set(0, 0.28, 0); head.add(me); [-0.12, 0, 0.12].forEach((x) => B(head, [0.06, 0.1, 0.06], [x, 0.36, 0.15], '#d4a63a')); B(body, [0.5, 0.6, 0.05], [0, 0.7, -0.16], '#9b1c1c'); }
      } else if (thm === 'renaissance') {
        B(body, [0.48, 0.06, 0.29], [0, 0.55, 0], '#3a2516');
        if (isRev) { B(body, [0.5, 0.55, 0.3], [0, 0.3, 0], new T.Color(shirt).lerp(new T.Color('#2a1a10'), 0.5).getStyle()); B(head, [0.4, 0.06, 0.38], [0, 0.22, 0], '#1a1410'); B(head, [0.3, 0.06, 0.3], [0, 0.27, 0], '#1a1410'); }
        else if (acc === 'beanie' || acc === 'cap' || acc === 'headset') { B(head, [0.46, 0.08, 0.44], [0.03, 0.23, 0], acc === 'cap' ? '#1e3a5a' : '#8c2d1a'); if (acc === 'headset') B(head, [0.03, 0.22, 0.12], [-0.18, 0.34, -0.05], '#f1e6cc'); }
        else if (acc === 'glasses') { B(head, [0.4, 0.06, 0.38], [0, 0.22, 0], '#1a1410'); B(head, [0.3, 0.06, 0.3], [0, 0.27, 0], '#1a1410'); }
        else if (acc === 'tie') { const r = new T.Mesh(new T.CylinderGeometry(0.22, 0.22, 0.08, 12), m('#f6efe0')); r.position.set(0, 1.03, 0); body.add(r); }
        else if (acc === 'crown') { const r = new T.Mesh(new T.TorusGeometry(0.19, 0.035, 6, 14), m('#4f7a3a')); r.rotation.x = Math.PI / 2; r.position.set(0, 0.2, 0); head.add(r); }
      } else if (thm === 'futuristic') {
        const c = p.isEm ? '#ff4fd8' : '#22d3ee';
        B(body, [0.04, 0.5, 0.01], [0, 0.76, 0.14], c).material = this.mat(c, { emissive: c, ei: 1.5, opacity: op });
        if (acc === 'glasses' || acc === 'cap' || acc === 'none') { const v = new T.Mesh(new T.BoxGeometry(0.38, 0.08, 0.04), this.mat(c, { emissive: c, ei: 1.3, opacity: op })); v.position.set(0, 0.03, 0.18); head.add(v); }
        if (acc === 'cap') B(head, [0.42, 0.24, 0.4], [0, 0.12, -0.02], '#dfe8f5');
        if (acc === 'beanie') { B(head, [0.4, 0.4, 0.38], [0, 0.02, 0], '#c9d4e4'); const v = new T.Mesh(new T.BoxGeometry(0.3, 0.06, 0.02), this.mat('#ff4f6a', { emissive: '#ff4f6a', ei: 1.5, opacity: op })); v.position.set(0, 0.03, 0.2); head.add(v); }
        if (acc === 'headset') { B(head, [0.02, 0.3, 0.02], [0.17, 0.32, 0], '#dfe8f5'); const t = new T.Mesh(new T.SphereGeometry(0.04, 8, 6), this.mat(c, { emissive: c, ei: 1.5, opacity: op })); t.position.set(0.17, 0.48, 0); head.add(t); }
        if (acc === 'tie') B(body, [0.5, 0.08, 0.3], [0, 1.0, 0], '#dfe8f5');
        if (acc === 'crown') { const h = new T.Mesh(new T.TorusGeometry(0.24, 0.02, 6, 24), this.mat('#ffd34f', { emissive: '#ffb000', ei: 1.5, opacity: op })); h.rotation.x = Math.PI / 2; h.position.set(0, 0.42, 0); head.add(h); }
      }
    }

    // -------------------------------------------------------------- HTML overlays
    buildOverlays() {
      const th = this.th, tg = th.tag, mode = this.getAttribute('labels') || 'redesign';
      this.labelLayer.innerHTML = ''; this.svg.innerHTML = '';
      for (const rl of this.roomLabels) this.labelLayer.appendChild(rl.el);
      this.linkEls = this.links.map((l) => {
        const st = l.kind === 'deleg' ? th.deleg : th.wait;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('fill', 'none'); path.setAttribute('stroke', st.color); path.setAttribute('stroke-width', st.width); path.setAttribute('stroke-dasharray', st.dash);
        path.setAttribute('stroke-linecap', st.cap || 'butt'); path.setAttribute('opacity', '0.9'); path.style.animation = 'osdash 2.4s linear infinite';
        this.svg.appendChild(path); return path;
      });
      if (mode === 'none') { this.people.forEach((p) => (p.lab = null)); return; }
      for (const p of this.people) {
        if (mode === 'current') {
          const tag = document.createElement('div');
          tag.style.cssText = `position:absolute;left:0;top:0;white-space:nowrap;font:600 12px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:1px 8px;border-radius:6px;border:1px solid ${p.isEm ? '#f97316' : '#334155'};background:${p.isEm ? '#f97316' : '#0d1117e6'};color:${p.isEm ? '#111' : 'white'};${p.dim ? 'opacity:.5;font-weight:500;' : ''}`;
          tag.innerHTML = p.name + (p.badge ? `<span style="position:absolute;top:-9px;right:-10px;background:#ea580c;color:white;border:2px solid #0d1117;border-radius:10px;font-size:10px;padding:0 5px">${p.badge}</span>` : '');
          this.labelLayer.appendChild(tag); p.tag = tag;
          if (p.bubble && !p.dim) {
            const b = document.createElement('div');
            b.style.cssText = `position:absolute;left:0;top:0;white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis;font:11px/1.45 ui-monospace,"SF Mono",Menlo,Consolas,monospace;color:#e6e9ee;background:#0d1117e6;border:1.5px solid ${this.th.status[p.status]};border-radius:4px;padding:1px 7px`;
            b.textContent = p.bubble; this.labelLayer.appendChild(b); p.bub = b;
          }
          continue;
        }
        const col = p.dim ? th.status.absent : th.status[p.status];
        const el = document.createElement('div');
        const em = p.isEm;
        el.style.cssText = `position:absolute;left:0;top:0;display:flex;align-items:center;gap:6px;white-space:nowrap;padding:${em ? '2px 8px' : '2px 8px 2px 6px'};border-radius:${tg.radius};background:${em ? tg.em : tg.bg};border:1px solid ${em ? tg.em : p.status === 'waiting' ? col : tg.border};color:${em ? tg.emText : tg.text};font:600 12px/1.35 ${tg.font};box-shadow:0 2px 8px rgba(0,0,0,.35);transition:opacity .15s`;
        const g = document.createElement('span'); g.style.cssText = 'display:inline-flex;align-items:center'; g.innerHTML = em ? '' : glyphHTML(p.dim ? 'absent' : p.status, col);
        const nm = document.createElement('span'); nm.textContent = p.name;
        const act = document.createElement('span');
        act.style.cssText = `font:500 11px/1.35 ${tg.mono};color:${p.status === 'waiting' ? col : tg.mute};max-width:190px;overflow:hidden;text-overflow:ellipsis`;
        act.textContent = em ? '' : p.bubble || '';
        el.append(g, nm, act);
        if (em && p.badge) { const bd = document.createElement('span'); bd.textContent = p.badge; bd.style.cssText = `background:#111;color:${tg.em};border-radius:8px;padding:0 5px;font:700 10px/1.5 ${tg.mono}`; el.appendChild(bd); }
        this.labelLayer.appendChild(el);
        p.lab = { el, g, nm, act };
      }
      // measure label modes once
      for (const p of this.people) if (p.lab) {
        const { el, act, nm } = p.lab;
        p.lab.wFull = el.offsetWidth; act.style.display = 'none'; p.lab.wName = el.offsetWidth; nm.style.display = 'none'; p.lab.wGlyph = el.offsetWidth; nm.style.display = ''; act.style.display = '';
        p.lab.h = el.offsetHeight; p.lab.mode = 'full';
      }
    }

    project(v) { const p = v.clone().project(this.camera); return [(p.x * 0.5 + 0.5) * this.clientWidth, (-p.y * 0.5 + 0.5) * this.clientHeight]; }

    frame() {
      if (!this.scene) return;
      const dt = Math.min(0.05, this.clock.getDelta()), t0 = this.clock.elapsedTime;
      // hover
      if (this.pointerIn) { this.ray.setFromCamera(this.mouse, this.camera); const hit = this.ray.intersectObjects(this.people.map((p) => p.hit))[0]; this.hovered = hit ? hit.object.userData.key : null; }
      for (const p of this.people) {
        const t = t0 + p.phase; let aL = 0, aR = 0, by = 0, hz = 0;
        if (p.status === 'working' && !p.dim) { aL = -1.15 + Math.sin(t * 17) * 0.12; aR = -1.15 + Math.sin(t * 17 + 1.4) * 0.12; }
        else if (p.status === 'reviewing') { aL = -0.25; aR = -2.1; hz = Math.sin(t * 1.4) * 0.12; }
        else if (p.status === 'waiting') { by = Math.abs(Math.sin(t * 3.5)) * 0.07; aR = -2.6 + Math.sin(t * 7) * 0.2; }
        else by = Math.sin(t * 1.8) * 0.01;
        p.armL.rotation.x = aL; p.armR.rotation.x = aR || aL; p.body.position.y = by; p.head.rotation.z = hz;
        p.ring.scale.setScalar(p.status === 'waiting' ? 1 + Math.sin(t * 5) * 0.12 : 1);
        p.alert.visible = p.status === 'waiting' && !p.dim && !p.isEm; p.alert.position.y = 2.05 + Math.sin(t * 5) * 0.05;
      }
      for (const s of this.spinners || []) { if (s.bob) s.o.position.y = 1.2 + Math.sin(t0 * 2) * 0.08; else if (s.axis === 'y') s.o.rotation.y += dt * s.s; else s.o.rotation.z += dt * s.s; }
      for (const f of this.flames) { const k = 0.85 + Math.sin(t0 * 13 + f.ph) * 0.1 + Math.sin(t0 * 7.3 + f.ph) * 0.08; f.pl.intensity = 6 * k; f.fl.scale.set(1, k, 1); }
      if (this.snow) { const a = this.snow.geometry.attributes.position; for (let i = 0; i < a.count; i++) { let y = a.getY(i) - dt * 1.1; if (y < 0) y = 16; a.setY(i, y); a.setX(i, a.getX(i) + Math.sin(t0 + i) * dt * 0.15); } a.needsUpdate = true; }
      if (this._shadowFrames > 0) { this._shadowFrames--; this.renderer.shadowMap.needsUpdate = true; }
      this.renderer.render(this.scene, this.camera);
      this.overlays();
    }

    overlays() {
      const V = T.Vector3;
      for (const rl of this.roomLabels) { const [x, y] = this.project(rl.p); rl.el.style.transform = `translate(${x}px,${y}px) translate(0,-100%)`; }
      const byKey = Object.fromEntries(this.people.map((p) => [p.key, p]));
      this.links.forEach((l, i) => {
        const a = byKey[l.from].pos, b = byKey[l.to].pos, path = this.linkEls[i];
        const A = new V(a.x, 1.45, a.z), B = new V(b.x, 1.45, b.z), M = new V((a.x + b.x) / 2, 1.45 + Math.min(4, a.distanceTo(b) * 0.25), (a.z + b.z) / 2);
        let d = ''; for (let s = 0; s <= 24; s++) { const u = s / 24; const P = A.clone().multiplyScalar((1 - u) ** 2).add(M.clone().multiplyScalar(2 * u * (1 - u))).add(B.clone().multiplyScalar(u * u)); const [x, y] = this.project(P); d += (s ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); }
        path.setAttribute('d', d);
      });
      const mode = this.getAttribute('labels') || 'redesign';
      if (mode === 'current') {
        for (const p of this.people) {
          const [x, y] = this.project(new V(p.pos.x, 0.08 + 1.78, p.pos.z)); p.tag.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
          if (p.bub) { const [bx, by] = this.project(new V(p.pos.x, 0.03, p.pos.z)); p.bub.style.transform = `translate(${bx}px,${by + 26}px) translate(-50%,-50%)`; }
        }
        return;
      }
      // redesign: priority placement with progressive collapse
      const prio = (p) => (p.key === this.hovered || p.sel ? 0 : p.isEm ? 1 : p.status === 'waiting' ? 2 : p.status === 'reviewing' ? 3 : p.status === 'working' ? 4 : p.status === 'idle' ? 5 : 9);
      const order = this.people.filter((p) => p.lab).sort((a, b) => prio(a) - prio(b));
      const placed = [];
      const hit = (r) => placed.some((q) => r.x < q.x + q.w + 4 && r.x + r.w + 4 > q.x && r.y < q.y + q.h + 2 && r.y + r.h + 2 > q.y);
      for (const p of order) {
        const L = p.lab, [x, y] = this.project(new V(p.pos.x, 0.08 + 1.9, p.pos.z));
        const focus = p.key === this.hovered || p.sel;
        let modes = p.dim ? (focus ? ['full'] : ['hidden']) : focus || p.status === 'waiting' || p.isEm ? ['full', 'name'] : ['full', 'name', 'glyph'];
        let chosen = 'glyph';
        for (const md of modes) { if (md === 'hidden') { chosen = 'hidden'; break; } const w = md === 'full' ? L.wFull : md === 'name' ? L.wName : L.wGlyph; const r = { x: x - w / 2, y: y - L.h, w, h: L.h }; if (!hit(r) || md === modes[modes.length - 1]) { chosen = md; placed.push(r); break; } }
        if (p.dim && focus) chosen = 'name';
        if (L.mode !== chosen) {
          L.mode = chosen; L.el.style.opacity = chosen === 'hidden' ? '0' : '1';
          L.nm.style.display = chosen === 'glyph' ? 'none' : ''; L.act.style.display = chosen === 'full' && L.act.textContent ? '' : 'none';
          L.el.style.zIndex = String(20 - prio(p));
        }
        L.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
      }
    }
  }
  customElements.define('office-scene', OfficeScene);
})();
