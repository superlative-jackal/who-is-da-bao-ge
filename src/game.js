import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { HEROES, GAME_MODES, DIFFICULTIES } from './heroes.js';
import { GiantDormArena } from './dorm_arena.js';
import { EffectsManager } from './effects.js';
import { SoundEngine } from './audio.js';

const $ = (id) => document.getElementById(id);

class DaBaoGeGame {
  constructor() {
    this.state = 'lobby'; // 'lobby' | 'playing' | 'paused' | 'gameover'
    this.modeId = 'limited';
    this.playType = 'ai'; // 'ai' | 'online'
    this.difficulty = 'normal';
    this.selectedHeroIdx = 0;
    this.aiHeroChoice = 'random';

    this.audio = new SoundEngine();

    // Renderer & Scene
    this.wrap = $('canvas-wrap');
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.wrap.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x162238);
    this.scene.fog = new THREE.FogExp2(0x162238, 0.007);

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 240);
    this.scene.add(this.camera);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.38,
      0.32,
      0.85
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this._setupLights();

    this.effects = new EffectsManager(this.scene);
    this.arena = new GiantDormArena(this.scene);
    this.arena.build();

    // Assets
    this.heroModels = {};
    this.grenadeVM = this._buildGrenadeViewmodel();

    this.lobbyStage = new THREE.Group();
    this.lobbyStage.position.set(0, 4.45, 0); // Stand on giant center dorm table!
    this.scene.add(this.lobbyStage);
    this.lobbyHeroMesh = null;
    this.lobbyYaw = 0.25;
    this.isDraggingLobby = false;
    this.lastDragX = 0;

    // Input & Touch
    this.keys = {};
    this.isPointerLocked = false;
    this.touchEnabled = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.joyVec = { x: 0, y: 0 };

    // Entities
    this.player = null;
    this.ai = null;
    this.remotePlayers = new Map(); // pid -> { id, hero, name, group, hp, kills, deaths }
    this.grenades = [];
    this.cameraShake = 0;
    this.isTPS = false;

    // Online WebSocket
    this.ws = null;
    this.myPid = null;
    this.isHost = false;
    this.roomId = this._getInitialRoomCode();
    this.netSyncTimer = 0;

    this.clock = new THREE.Clock();
    this.elapsed = 0;

    this._loadHeroAssets();
    this._initUI();
    this._initTouchControls();
    this._selectHero(0);
    this._updateModeUI();
    this._loop();

    if (new URLSearchParams(location.search).get('room')) {
      this._setPlayType('online');
    }
  }

  _getInitialRoomCode() {
    const p = new URLSearchParams(location.search).get('room');
    if (p) return p.toUpperCase().slice(0, 12);
    return '306' + Math.random().toString(36).slice(2, 4).toUpperCase();
  }

  _setupLights() {
    this.scene.add(new THREE.HemisphereLight(0xfff5e4, 0x2b3648, 1.15));

    const dir = new THREE.DirectionalLight(0xfff8ee, 1.35);
    dir.position.set(14, 24, -18);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    const d = 38;
    dir.shadow.camera.left = -d;
    dir.shadow.camera.right = d;
    dir.shadow.camera.top = d;
    dir.shadow.camera.bottom = -d;
    this.scene.add(dir);

    const p1 = new THREE.PointLight(0xffe6ba, 1.4, 55);
    p1.position.set(0, 18, 0);
    this.scene.add(p1);
  }

  _buildGrenadeViewmodel() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0x2a3b2a, roughness: 0.4, metalness: 0.5 })
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.078, 0.012, 8, 20),
      new THREE.MeshBasicMaterial({ color: 0xff7b1c })
    );
    ring.rotation.x = Math.PI / 2;
    g.add(body, ring);
    g.position.set(0.30, -0.26, -0.45);
    return g;
  }

  _loadHeroAssets() {
    const texLoader = new THREE.TextureLoader();
    for (const h of HEROES) {
      const tex = texLoader.load(h.cutout);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.heroModels[h.id] = this._buildPhoto3DHero(h, tex);
    }

    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(1.3, 1.5, 0.2, 28),
      new THREE.MeshStandardMaterial({ color: 0x10182a, metalness: 0.6, roughness: 0.3 })
    );
    ped.position.y = -0.1;
    this.lobbyStage.add(ped);

    this.lobbyRing = new THREE.Mesh(
      new THREE.RingGeometry(1.32, 1.46, 40),
      new THREE.MeshBasicMaterial({ color: 0x2de2ff, side: THREE.DoubleSide })
    );
    this.lobbyRing.rotation.x = -Math.PI / 2;
    this.lobbyRing.position.y = 0.02;
    this.lobbyStage.add(this.lobbyRing);
  }

  _buildPhoto3DHero(hero, cutoutTex) {
    const group = new THREE.Group();

    const bodyGeo = new THREE.CylinderGeometry(0.95, 0.95, 1.55, 28, 1, true, -Math.PI * 0.24, Math.PI * 0.48);
    const bodyMat = new THREE.MeshBasicMaterial({
      map: cutoutTex,
      transparent: true,
      alphaTest: 0.12,
      side: THREE.DoubleSide,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.position.set(0, 1.15, -0.78);
    group.add(bodyMesh);

    const auraGeo = new THREE.CylinderGeometry(0.97, 0.97, 1.58, 28, 1, true, -Math.PI * 0.25, Math.PI * 0.50);
    const auraMat = new THREE.MeshBasicMaterial({
      map: cutoutTex,
      color: hero.colorInt,
      transparent: true,
      opacity: 0.26,
      alphaTest: 0.12,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const auraMesh = new THREE.Mesh(auraGeo, auraMat);
    auraMesh.position.set(0, 1.15, -0.82);
    group.add(auraMesh);

    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x181c28, roughness: 0.7 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x0d1018, roughness: 0.45 });
    const neonMat = new THREE.MeshBasicMaterial({ color: hero.colorInt });

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.095, 0.72, 12), pantsMat);
      leg.position.set(side * 0.15, 0.38, 0);
      group.add(leg);

      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.11, 0.26), bootMat);
      boot.position.set(side * 0.15, 0.055, 0.04);
      group.add(boot);

      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.156, 0.024, 0.27), neonMat);
      sole.position.set(side * 0.15, 0.012, 0.04);
      group.add(sole);
    }

    return group;
  }

  _initUI() {
    const cardsEl = $('hero-cards');
    cardsEl.innerHTML = '';
    HEROES.forEach((h, idx) => {
      const card = document.createElement('button');
      card.className = 'hero-card' + (idx === 0 ? ' active' : '');
      card.style.setProperty('--hero-color', h.colorHex);
      card.innerHTML = `
        <img src="${h.portrait}" alt="${h.shortName}" />
        <div>
          <div class="hc-name">${h.shortName}</div>
          <div class="hc-sub">${h.name.split('//')[0].trim()}</div>
        </div>
      `;
      card.addEventListener('click', () => this._selectHero(idx));
      cardsEl.appendChild(card);
    });

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.modeId = btn.dataset.mode;
        this._updateModeUI();
        if (this.playType === 'online' && this.ws && this.isHost) {
          this._wsSend({ type: 'set_mode', mode: this.modeId });
        }
      });
    });

    document.querySelectorAll('.playtype-btn').forEach((btn) => {
      btn.addEventListener('click', () => this._setPlayType(btn.dataset.ptype));
    });

    document.querySelectorAll('.diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.difficulty = btn.dataset.diff;
      });
    });

    $('ai-hero-select').addEventListener('change', (e) => { this.aiHeroChoice = e.target.value; });
    $('chk-bgm').addEventListener('change', (e) => this.audio.setBGM(e.target.checked));
    $('chk-touch').checked = this.touchEnabled;
    $('chk-touch').addEventListener('change', (e) => { this.touchEnabled = e.target.checked; });

    $('btn-copy-link').addEventListener('click', () => {
      const url = `${location.origin}${location.pathname}?room=${this.roomId}`;
      navigator.clipboard?.writeText(url).catch(() => {});
      $('btn-copy-link').textContent = '✅ 已复制链接!';
      setTimeout(() => { $('btn-copy-link').textContent = '🔗 复制分享链接'; }, 2000);
    });

    $('btn-deploy').addEventListener('click', () => {
      if (this.playType === 'online') {
        if (this.isHost) {
          this._wsSend({ type: 'start_match', mode: this.modeId });
          this.startMatch();
        }
      } else {
        this.startMatch();
      }
    });

    $('btn-hud-menu').addEventListener('click', () => {
      if (document.pointerLockElement) document.exitPointerLock();
      this.state = 'paused';
      $('pause-modal').classList.remove('hidden');
    });
    $('btn-resume').addEventListener('click', () => {
      $('pause-modal').classList.add('hidden');
      this.state = 'playing';
      if (!this.touchEnabled) this._requestLock();
    });
    $('btn-back-lobby').addEventListener('click', () => this.returnToLobby());
    $('btn-retry').addEventListener('click', () => this.startMatch());
    $('btn-go-lobby').addEventListener('click', () => this.returnToLobby());

    // Lobby Drag
    this.wrap.addEventListener('pointerdown', (e) => {
      if (this.state === 'lobby') {
        this.isDraggingLobby = true;
        this.lastDragX = e.clientX;
      } else if (this.state === 'playing' && !this.touchEnabled && !this.isPointerLocked) {
        this._requestLock();
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (this.state === 'lobby' && this.isDraggingLobby) {
        const dx = e.clientX - this.lastDragX;
        this.lastDragX = e.clientX;
        this.lobbyYaw += dx * 0.012;
      }
    });
    window.addEventListener('pointerup', () => { this.isDraggingLobby = false; });

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.renderer.domElement;
      if (!this.isPointerLocked && this.state === 'playing' && !this.touchEnabled) {
        this.state = 'paused';
        $('pause-modal').classList.remove('hidden');
      } else if (this.isPointerLocked && this.state === 'paused') {
        this.state = 'playing';
        $('pause-modal').classList.add('hidden');
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing' || !this.isPointerLocked || !this.player) return;
      this.player.yaw -= e.movementX * 0.0021;
      this.player.pitch -= e.movementY * 0.0021;
      this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch));
    });

    window.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing' || this.touchEnabled || !this.isPointerLocked) return;
      if (e.button === 0) this._throwGrenade();
    });

    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (this.state !== 'playing') return;
      if (e.code === 'Space') this._tryJump();
      if (e.code === 'KeyS') this._tryDash();
      if (e.code === 'KeyG') this._throwGrenade();
      if (e.code === 'KeyV') this._toggleView();
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.composer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  _initTouchControls() {
    const joyZone = $('joy-zone');
    const joyKnob = $('joy-knob');
    let joyTouchId = null;
    const center = { x: 0, y: 0 };

    joyZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      joyTouchId = t.identifier;
      const rect = $('joy-base').getBoundingClientRect();
      center.x = rect.left + rect.width / 2;
      center.y = rect.top + rect.height / 2;
    }, { passive: false });

    joyZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier !== joyTouchId) continue;
        const dx = t.clientX - center.x;
        const dy = t.clientY - center.y;
        const maxR = 42;
        const d = Math.hypot(dx, dy) || 1;
        const clamped = Math.min(maxR, d);
        const nx = (dx / d) * clamped;
        const ny = (dy / d) * clamped;
        joyKnob.style.transform = `translate(${nx}px, ${ny}px)`;
        this.joyVec.x = nx / maxR;
        this.joyVec.y = -ny / maxR;
      }
    }, { passive: false });

    const resetJoy = () => {
      joyTouchId = null;
      joyKnob.style.transform = 'translate(0px, 0px)';
      this.joyVec.x = 0;
      this.joyVec.y = 0;
    };
    joyZone.addEventListener('touchend', resetJoy);
    joyZone.addEventListener('touchcancel', resetJoy);

    // Right Aim Drag
    const aimZone = $('aim-zone');
    let aimTouchId = null;
    let lastAim = { x: 0, y: 0 };
    aimZone.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      aimTouchId = t.identifier;
      lastAim = { x: t.clientX, y: t.clientY };
    });
    aimZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (!this.player) return;
      for (const t of e.changedTouches) {
        if (t.identifier !== aimTouchId) continue;
        const dx = t.clientX - lastAim.x;
        const dy = t.clientY - lastAim.y;
        lastAim = { x: t.clientX, y: t.clientY };
        this.player.yaw -= dx * 0.0055;
        this.player.pitch -= dy * 0.0045;
        this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch));
      }
    }, { passive: false });

    $('tbtn-jump').addEventListener('touchstart', (e) => { e.preventDefault(); this._tryJump(); });
    $('tbtn-dash').addEventListener('touchstart', (e) => { e.preventDefault(); this._tryDash(); });
    $('tbtn-throw').addEventListener('touchstart', (e) => { e.preventDefault(); this._throwGrenade(); });
  }

  _setPlayType(ptype) {
    this.playType = ptype;
    document.querySelectorAll('.playtype-btn').forEach((b) => b.classList.toggle('active', b.dataset.ptype === ptype));
    $('ai-panel').classList.toggle('hidden', ptype !== 'ai');
    $('online-panel').classList.toggle('hidden', ptype !== 'online');

    if (ptype === 'online') {
      $('room-code-label').textContent = this.roomId;
      $('btn-deploy-text').textContent = '开始联机对局 (房主)';
      this._connectWS();
    } else {
      $('btn-deploy-text').textContent = '立即开炸 (开始 1V1)';
      if (this.ws) { this.ws.close(); this.ws = null; }
    }
  }

  _connectWS() {
    if (this.ws && this.ws.readyState <= 1) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.ws = new WebSocket(`${proto}//${location.host}/ws?room=${this.roomId}`);
    if (this._wsPingTimer) clearInterval(this._wsPingTimer);
    this._wsPingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === 1) this._wsSend({ type: 'ping' });
    }, 25000);
    this.ws.onclose = () => {
      if (this.playType === 'online' && this.state === 'lobby') {
        setTimeout(() => this._connectWS(), 2500);
      }
    };
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'welcome') {
        this.myPid = msg.playerId;
      } else if (msg.type === 'room_state') {
        this.isHost = msg.hostId === this.myPid;
        this.modeId = msg.mode;
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === this.modeId));
        this._updateModeUI();
        $('room-count').textContent = msg.players.length;
        $('room-status-hint').textContent = this.isHost ? '你是房主，可随时点击下方开始！' : '等待房主开始对局...';
        $('btn-deploy').disabled = !this.isHost;

        const listEl = $('room-players');
        listEl.innerHTML = '';
        for (const pl of msg.players) {
          const h = HEROES.find((x) => x.id === pl.hero) || HEROES[0];
          const div = document.createElement('div');
          div.className = 'rp-item';
          div.innerHTML = `<img src="${h.portrait}" /><span>${pl.name} (${h.shortName})${pl.isHost ? ' 👑' : ''}</span>`;
          listEl.appendChild(div);
        }
        this._syncRemoteRoster(msg.players);
      } else if (msg.type === 'match_start') {
        this.modeId = msg.mode;
        this.startMatch();
      } else if (msg.type === 'state') {
        const rp = this.remotePlayers.get(msg.from);
        if (rp) {
          rp.group.position.set(msg.x, msg.y, msg.z);
          rp.group.rotation.y = msg.yaw + Math.PI;
          rp.hp = msg.hp;
          rp.kills = msg.kills;
          rp.deaths = msg.deaths;
        }
      } else if (msg.type === 'throw_nade') {
        this._spawnGrenade(
          new THREE.Vector3(msg.x, msg.y, msg.z),
          new THREE.Vector3(msg.vx, msg.vy, msg.vz),
          msg.from
        );
      } else if (msg.type === 'damage' && msg.target === this.myPid) {
        this._damagePlayer(msg.amount, msg.from);
      } else if (msg.type === 'player_left') {
        const rp = this.remotePlayers.get(msg.playerId);
        if (rp) { this.scene.remove(rp.group); this.remotePlayers.delete(msg.playerId); }
      }
    };
  }

  _wsSend(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }

  _syncRemoteRoster(players) {
    const ids = new Set(players.map((p) => p.id));
    for (const [pid, rp] of this.remotePlayers.entries()) {
      if (!ids.has(pid)) { this.scene.remove(rp.group); this.remotePlayers.delete(pid); }
    }
    for (const pl of players) {
      if (pl.id === this.myPid) continue;
      const h = HEROES.find((x) => x.id === pl.hero) || HEROES[0];
      if (!this.remotePlayers.has(pl.id)) {
        const group = this.heroModels[h.id].clone();
        this.scene.add(group);
        this.remotePlayers.set(pl.id, { id: pl.id, hero: h, name: pl.name, group, hp: 100, kills: 0, deaths: 0 });
      }
    }
  }

  _selectHero(idx) {
    this.selectedHeroIdx = idx;
    const h = HEROES[idx];
    document.querySelectorAll('.hero-card').forEach((el, i) => el.classList.toggle('active', i === idx));

    $('dossier-portrait').src = h.portrait;
    $('dossier-role').textContent = h.role;
    $('dossier-role').style.color = h.colorHex;
    $('dossier-name').textContent = h.name;
    $('skill-dash-name').textContent = `${h.dash.name} (${h.dash.cooldown}s)`;
    $('skill-dash-desc').textContent = h.dash.desc;

    if (this.lobbyHeroMesh) this.lobbyStage.remove(this.lobbyHeroMesh);
    this.lobbyHeroMesh = this.heroModels[h.id].clone();
    this.lobbyHeroMesh.scale.setScalar(1.3);
    this.lobbyStage.add(this.lobbyHeroMesh);
    if (this.lobbyRing) this.lobbyRing.material.color.setHex(h.colorInt);

    if (this.playType === 'online') {
      this._wsSend({ type: 'select_hero', hero: h.id });
    }
  }

  _updateModeUI() {
    const m = GAME_MODES[this.modeId];
    $('mode-summary').textContent = `${m.label} · ${m.maxHp} HP`;
    $('nade-rule-desc').textContent = m.desc;
  }

  _requestLock() {
    try {
      const r = this.renderer.domElement.requestPointerLock();
      if (r && r.catch) r.catch(() => {});
    } catch (_) {}
  }

  startMatch() {
    this.audio.ensure();
    if ($('chk-bgm').checked) this.audio.startBGM();

    this.state = 'playing';
    this.lobbyStage.visible = false;
    $('lobby-ui').classList.add('hidden');
    $('gameover-modal').classList.add('hidden');
    $('pause-modal').classList.add('hidden');
    $('game-hud').classList.remove('hidden');
    $('touch-controls').classList.toggle('hidden', !this.touchEnabled);

    this.effects.clear();
    for (const g of this.grenades) this.scene.remove(g.mesh);
    this.grenades.length = 0;

    if (this.ai && this.ai.group) { this.scene.remove(this.ai.group); this.ai = null; }
    if (this.player?.tpsModel) this.scene.remove(this.player.tpsModel);
    this.camera.remove(this.grenadeVM);

    const hero = HEROES[this.selectedHeroIdx];
    const mode = GAME_MODES[this.modeId];
    this.isTPS = $('chk-tps').checked;

    const spawnIdx = this.playType === 'online' && this.myPid ? (this.myPid - 1) % 4 : 0;
    const sp = this.arena.spawnPoints[spawnIdx].clone();

    const tpsModel = this.heroModels[hero.id].clone();
    this.scene.add(tpsModel);

    this.player = {
      hero,
      pos: sp,
      vel: new THREE.Vector3(),
      yaw: spawnIdx === 1 ? Math.PI : 0,
      pitch: 0,
      onGround: false,
      jumpsLeft: 2,
      hp: mode.maxHp,
      maxHp: mode.maxHp,
      grenades: mode.startGrenades,
      throwCd: 0,
      dashCd: 0,
      dashTimer: 0,
      dashDir: new THREE.Vector3(),
      kills: 0,
      deaths: 0,
      tpsModel,
    };

    this.camera.add(this.grenadeVM);
    this._applyViewMode();

    this.arena.setPickupsVisible(!mode.infinite);
    $('hud-mode-label').textContent = mode.label;
    $('hud-room-label').textContent = this.playType === 'online' ? `联机房间 ${this.roomId}` : `人机 1V1 (${DIFFICULTIES[this.difficulty].label})`;
    $('hud-nade-sub').textContent = mode.infinite ? '无限手雷狂轰模式' : '地图可拾取手雷补给';

    if (this.playType === 'ai') {
      let aiHero;
      if (this.aiHeroChoice === 'random') {
        const others = HEROES.filter((_, i) => i !== this.selectedHeroIdx);
        aiHero = others[Math.floor(Math.random() * others.length)];
      } else {
        aiHero = HEROES.find((h) => h.id === this.aiHeroChoice) || HEROES[1];
      }
      this._spawnAI(aiHero, mode);
    }

    $('hud-avatar').src = hero.portrait;
    $('hud-hero-name').textContent = hero.shortName;
    $('hud-dash-name').textContent = hero.dash.name;

    this._announce('谁是大爆哥！', `${mode.label} · 只有手雷与冲刺！`, '#ff9a2e');
    if (!this.touchEnabled) this._requestLock();
  }

  _spawnAI(aiHero, mode) {
    const group = this.heroModels[aiHero.id].clone();
    group.position.copy(this.arena.spawnPoints[1]);
    this.scene.add(group);
    this.ai = {
      hero: aiHero,
      group,
      hp: mode.maxHp,
      maxHp: mode.maxHp,
      kills: 0,
      deaths: 0,
      strafeDir: 1,
      strafeTimer: 1.4,
      throwTimer: 1.5,
    };
  }

  _applyViewMode() {
    this.grenadeVM.visible = !this.isTPS;
    if (this.player?.tpsModel) this.player.tpsModel.visible = this.isTPS;
  }

  _toggleView() {
    this.isTPS = !this.isTPS;
    this._applyViewMode();
  }

  returnToLobby() {
    if (document.pointerLockElement) document.exitPointerLock();
    this.state = 'lobby';
    this.audio.stopBGM();
    if (this.ai?.group) { this.scene.remove(this.ai.group); this.ai = null; }
    if (this.player?.tpsModel) this.scene.remove(this.player.tpsModel);
    this.camera.remove(this.grenadeVM);
    this.lobbyStage.visible = true;
    $('game-hud').classList.add('hidden');
    $('pause-modal').classList.add('hidden');
    $('gameover-modal').classList.add('hidden');
    $('lobby-ui').classList.remove('hidden');
  }

  _tryJump() {
    const p = this.player;
    if (p && p.jumpsLeft > 0) {
      p.vel.y = p.hero.jumpForce;
      p.onGround = false;
      p.jumpsLeft--;
    }
  }

  _tryDash() {
    const p = this.player;
    if (!p || p.dashCd > 0) return;
    p.dashCd = p.hero.dash.cooldown;
    this.audio.playDash();

    const dir = this._getMoveDir();
    if (dir.lengthSq() < 0.01) dir.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    p.dashDir.copy(dir);
    p.dashTimer = 0.28;
    p.vel.x = dir.x * p.hero.dash.power;
    p.vel.z = dir.z * p.hero.dash.power;
    if (p.hero.dash.verticalBoost) { p.vel.y = p.hero.dash.verticalBoost; p.onGround = false; }
    this.effects.spawnBurst(p.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), p.hero.colorInt, 18, 9);
  }

  _throwGrenade() {
    const p = this.player;
    const mode = GAME_MODES[this.modeId];
    if (!p || p.throwCd > 0) return;
    if (!mode.infinite && p.grenades <= 0) return;

    if (!mode.infinite) p.grenades--;
    p.throwCd = mode.throwCooldown;
    this.audio.playDash();

    const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ')).normalize();
    const start = this.camera.position.clone().addScaledVector(dir, 0.9);
    const vel = dir.multiplyScalar(27);
    vel.y += 5.5;

    this._spawnGrenade(start, vel, 'me');
    if (this.playType === 'online') {
      this._wsSend({ type: 'throw_nade', x: start.x, y: start.y, z: start.z, vx: vel.x, vy: vel.y, vz: vel.z });
    }
  }

  _spawnGrenade(pos, vel, owner) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xff6b1a, emissive: 0xff4400, emissiveIntensity: 3.0 })
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.grenades.push({ mesh, vel, life: 1.15, owner });
  }

  _detonateGrenade(g) {
    const pos = g.mesh.position.clone();
    const mode = GAME_MODES[this.modeId];
    this.scene.remove(g.mesh);
    this.effects.addHugeExplosion(pos, 0xff6b1a);
    this.audio.playHugeExplosion();
    this.cameraShake = Math.max(this.cameraShake, 0.5);

    if (g.owner === 'me') {
      // Check AI hit
      if (this.ai) {
        const d = this.ai.group.position.distanceTo(pos);
        if (d < mode.nadeRadius) {
          const dmg = mode.nadeDamage * (1 - (d / mode.nadeRadius) * 0.45);
          this._damageAI(dmg, pos);
        }
      }
      // Check Remote Players hit (send damage event)
      for (const [pid, rp] of this.remotePlayers.entries()) {
        const d = rp.group.position.distanceTo(pos);
        if (d < mode.nadeRadius) {
          const dmg = mode.nadeDamage * (1 - (d / mode.nadeRadius) * 0.45);
          this._wsSend({ type: 'damage', target: pid, amount: dmg });
          this._flashHitmarker();
          this.effects.spawnFloatingDamage(rp.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)), dmg, false, this.camera);
        }
      }
    }

    // Self or AI/Remote grenade hitting local player
    const dp = this.player.pos.distanceTo(pos);
    if (dp < mode.nadeRadius) {
      const mult = g.owner === 'me' ? 0.35 : 1.0;
      const dmg = mode.nadeDamage * mult * (1 - (dp / mode.nadeRadius) * 0.45);
      this._damagePlayer(dmg, g.owner);
    }
  }

  _damageAI(dmg, hitPos) {
    if (!this.ai || this.ai.hp <= 0) return;
    this.ai.hp = Math.max(0, this.ai.hp - dmg);
    this.audio.playHit(false);
    this._flashHitmarker();
    this.effects.spawnFloatingDamage(this.ai.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)), dmg, dmg >= 50, this.camera);
    if (this.ai.hp <= 0) {
      this.player.kills++;
      this.ai.deaths++;
      this.audio.playKill();
      this._announce('BOOM! 淘汰对手', `${this.player.kills} : ${this.ai.kills}`, '#2eff9c');
      if (this.player.kills >= 3) {
        this._endGame(true);
      } else {
        this.ai.hp = this.ai.maxHp;
        this.ai.group.position.copy(this.arena.spawnPoints[1]);
      }
    }
  }

  _damagePlayer(dmg, attacker) {
    const p = this.player;
    p.hp = Math.max(0, p.hp - dmg);
    const vig = $('damage-vignette');
    vig.classList.add('active');
    setTimeout(() => vig.classList.remove('active'), 180);

    if (p.hp <= 0) {
      p.deaths++;
      if (this.playType === 'ai' && this.ai) {
        this.ai.kills++;
        if (this.ai.kills >= 3) { this._endGame(false); return; }
      }
      // Respawn
      const mode = GAME_MODES[this.modeId];
      p.hp = mode.maxHp;
      p.grenades = mode.startGrenades;
      p.pos.copy(this.arena.spawnPoints[Math.floor(Math.random() * 4)]);
      this._announce('被炸飞啦！', '已重新部署进场', '#ff2e88');
    }
  }

  _endGame(win) {
    this.state = 'gameover';
    if (document.pointerLockElement) document.exitPointerLock();
    $('go-title').textContent = win ? '🎉 你是真正的大爆哥！' : '💥 遗憾落败，再来一局！';
    $('go-kills').textContent = this.player.kills;
    $('go-deaths').textContent = this.player.deaths;
    $('gameover-modal').classList.remove('hidden');
  }

  _getMoveDir() {
    const p = this.player;
    let f = this.joyVec.y;
    let s = this.joyVec.x;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) f += 1;
    if (this.keys['ArrowDown']) f -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) s += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) s -= 1;

    const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const dir = new THREE.Vector3().addScaledVector(fwd, f).addScaledVector(right, s);
    if (dir.lengthSq() > 1) dir.normalize();
    return dir;
  }

  _updatePlayer(dt) {
    const p = this.player;
    const mode = GAME_MODES[this.modeId];
    if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);
    if (p.throwCd > 0) p.throwCd = Math.max(0, p.throwCd - dt);

    const moveDir = this._getMoveDir();
    if (p.dashTimer > 0) {
      p.dashTimer -= dt;
      p.vel.x = p.dashDir.x * p.hero.dash.power;
      p.vel.z = p.dashDir.z * p.hero.dash.power;
    } else {
      const accel = p.onGround ? 14 : 6;
      p.vel.x = THREE.MathUtils.lerp(p.vel.x, moveDir.x * p.hero.speed, Math.min(1, accel * dt));
      p.vel.z = THREE.MathUtils.lerp(p.vel.z, moveDir.z * p.hero.speed, Math.min(1, accel * dt));
    }
    p.vel.y -= 24.5 * dt;

    const nx = p.pos.x + p.vel.x * dt;
    if (!this._collidesAt(nx, p.pos.y, p.pos.z)) p.pos.x = nx; else p.vel.x = 0;
    const nz = p.pos.z + p.vel.z * dt;
    if (!this._collidesAt(p.pos.x, p.pos.y, nz)) p.pos.z = nz; else p.vel.z = 0;

    p.pos.y += p.vel.y * dt;
    const fy = this._getFloorHeightAt(p.pos.x, p.pos.y, p.pos.z);
    if (p.pos.y <= fy) { p.pos.y = fy; p.vel.y = 0; p.onGround = true; p.jumpsLeft = 2; }
    else p.onGround = false;

    p.pos.x = Math.max(-32, Math.min(32, p.pos.x));
    p.pos.z = Math.max(-27, Math.min(27, p.pos.z));

    for (const jp of this.arena.jumpPads) {
      if (Math.hypot(p.pos.x - jp.pos.x, p.pos.z - jp.pos.z) < jp.radius && Math.abs(p.pos.y - jp.pos.y) < 1.5) {
        p.vel.y = jp.boostY; p.onGround = false; p.jumpsLeft = 1;
        this.audio.playJumpPad();
      }
    }

    if (!mode.infinite) {
      for (const pk of this.arena.pickups) {
        if (pk.active && p.pos.distanceTo(pk.pos) < 2.0) {
          pk.active = false; pk.mesh.visible = false; pk.respawnTimer = 8.0;
          p.grenades = Math.min(mode.maxGrenades, p.grenades + 2);
          this.audio.playSkill('normal');
        }
      }
    }

    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.8);
    const sx = (Math.random() - 0.5) * this.cameraShake * 0.45;
    const sy = (Math.random() - 0.5) * this.cameraShake * 0.45;
    const eye = new THREE.Vector3(p.pos.x + sx, p.pos.y + 1.65 + sy, p.pos.z);

    if (this.isTPS) {
      const back = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      this.camera.position.copy(eye).addScaledVector(back, 3.8);
      this.camera.position.y += 0.6;
      p.tpsModel.position.copy(p.pos);
      p.tpsModel.rotation.y = p.yaw + Math.PI;
    } else {
      this.camera.position.copy(eye);
    }
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = p.yaw;
    this.camera.rotation.x = p.pitch;

    if (this.playType === 'online') {
      this.netSyncTimer -= dt;
      if (this.netSyncTimer <= 0) {
        this.netSyncTimer = 0.05;
        this._wsSend({ type: 'state', x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, hp: p.hp, kills: p.kills, deaths: p.deaths });
      }
    }
  }

  _updateAI(dt) {
    const ai = this.ai;
    if (!ai || ai.hp <= 0) return;
    const diff = DIFFICULTIES[this.difficulty];
    const dx = this.player.pos.x - ai.group.position.x;
    const dz = this.player.pos.z - ai.group.position.z;
    const dist = Math.hypot(dx, dz) || 1;
    ai.group.rotation.y = Math.atan2(dx, dz);

    ai.strafeTimer -= dt;
    if (ai.strafeTimer <= 0) { ai.strafeDir *= -1; ai.strafeTimer = 1.2 + Math.random(); }

    const fwd = dist > 14 ? 1 : dist < 8 ? -0.7 : 0;
    const nx = dx / dist, nz = dz / dist;
    const sx = -nz * ai.strafeDir * 0.85, sz = nx * ai.strafeDir * 0.85;
    const spd = ai.hero.speed * diff.speedMult;

    const tx = ai.group.position.x + (nx * fwd + sx) * spd * dt;
    if (!this._collidesAt(tx, ai.group.position.y, ai.group.position.z)) ai.group.position.x = tx;
    const tz = ai.group.position.z + (nz * fwd + sz) * spd * dt;
    if (!this._collidesAt(ai.group.position.x, ai.group.position.y, tz)) ai.group.position.z = tz;

    ai.throwTimer -= dt;
    if (ai.throwTimer <= 0 && dist < 32) {
      ai.throwTimer = diff.throwInterval + Math.random() * 0.5;
      const start = ai.group.position.clone().add(new THREE.Vector3(0, 1.5, 0));
      const target = this.player.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * diff.aimJitter, 0.8, (Math.random() - 0.5) * diff.aimJitter));
      const dir = target.sub(start).normalize();
      const vel = dir.multiplyScalar(23);
      vel.y += 5.5;
      this._spawnGrenade(start, vel, 'ai');
    }
  }

  _updateGrenades(dt) {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.life -= dt;
      g.vel.y -= 20 * dt;
      g.mesh.position.addScaledVector(g.vel, dt);
      if (g.mesh.position.y < 0.22) {
        g.mesh.position.y = 0.22;
        g.vel.y *= -0.45;
        g.vel.x *= 0.72;
        g.vel.z *= 0.72;
      }
      if (Math.abs(g.mesh.position.x) > 33) g.vel.x *= -0.6;
      if (Math.abs(g.mesh.position.z) > 28) g.vel.z *= -0.6;

      if (g.life <= 0) {
        this.grenades.splice(i, 1);
        this._detonateGrenade(g);
      }
    }
  }

  _collidesAt(x, y, z) {
    const r = 0.45;
    for (const box of this.arena.colliders) {
      if (x + r > box.min.x && x - r < box.max.x && z + r > box.min.z && z - r < box.max.z && y + 1.7 > box.min.y + 0.1 && y + 0.35 < box.max.y) {
        return true;
      }
    }
    return false;
  }

  _getFloorHeightAt(x, y, z) {
    let bestY = 0;
    const r = 0.4;
    for (const box of this.arena.colliders) {
      if (x + r > box.min.x && x - r < box.max.x && z + r > box.min.z && z - r < box.max.z && box.max.y <= y + 0.7 && box.max.y > bestY) {
        bestY = box.max.y;
      }
    }
    return bestY;
  }

  _updateHUD() {
    const p = this.player;
    const mode = GAME_MODES[this.modeId];
    if (!p) return;

    $('hud-hp-fill').style.width = `${Math.max(0, (p.hp / p.maxHp) * 100)}%`;
    $('hud-hp-text').textContent = `HP ${Math.ceil(p.hp)} / ${p.maxHp}`;
    $('hud-nades').textContent = mode.infinite ? '∞' : p.grenades;
    $('hud-kills').textContent = p.kills;
    $('hud-deaths').textContent = p.deaths;
    $('cd-dash').style.height = `${Math.min(100, (p.dashCd / p.hero.dash.cooldown) * 100)}%`;

    const sb = $('scoreboard-bar');
    sb.innerHTML = '';
    const chips = [{ name: `${p.hero.shortName}(我)`, img: p.hero.portrait, hp: p.hp / p.maxHp, k: p.kills }];
    if (this.ai) chips.push({ name: `${this.ai.hero.shortName}(AI)`, img: this.ai.hero.portrait, hp: this.ai.hp / this.ai.maxHp, k: this.ai.kills });
    for (const rp of this.remotePlayers.values()) {
      chips.push({ name: rp.name, img: rp.hero.portrait, hp: rp.hp / mode.maxHp, k: rp.kills });
    }
    for (const c of chips) {
      const d = document.createElement('div');
      d.className = 'sb-chip';
      d.innerHTML = `<img src="${c.img}" /><div><div>${c.name} · ${c.k}杀</div><div class="sb-hp"><div style="width:${Math.max(0, c.hp * 100)}%"></div></div></div>`;
      sb.appendChild(d);
    }

    this._drawRadar();
  }

  _drawRadar() {
    const canvas = $('radar-canvas');
    if (!canvas || !this.player) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(45,226,255,0.25)';
    ctx.beginPath(); ctx.arc(cx, cy, 48, 0, Math.PI * 2); ctx.stroke();

    const cos = Math.cos(this.player.yaw), sin = Math.sin(this.player.yaw), scale = 1.6;
    const targets = [];
    if (this.ai) targets.push(this.ai.group.position);
    for (const rp of this.remotePlayers.values()) targets.push(rp.group.position);

    for (const pos of targets) {
      const dx = pos.x - this.player.pos.x, dz = pos.z - this.player.pos.z;
      const rx = (dx * cos - dz * sin) * scale, ry = (dx * sin + dz * cos) * scale;
      const d = Math.hypot(rx, ry);
      const cl = d > 48 ? 48 / d : 1;
      ctx.fillStyle = '#ff2e55';
      ctx.beginPath(); ctx.arc(cx + rx * cl, cy + ry * cl, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#2eff9c';
    ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
  }

  _flashHitmarker() {
    const hm = $('hitmarker');
    hm.classList.add('active');
    clearTimeout(this._hmTimer);
    this._hmTimer = setTimeout(() => hm.classList.remove('active'), 110);
  }

  _announce(title, sub, color = '#ff9a2e') {
    const b = $('announcer-banner');
    $('announcer-title').textContent = title;
    $('announcer-title').style.color = color;
    $('announcer-sub').textContent = sub;
    b.classList.remove('hidden');
    clearTimeout(this._annTimer);
    this._annTimer = setTimeout(() => b.classList.add('hidden'), 2400);
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    this.arena.update(dt, this.elapsed, !GAME_MODES[this.modeId].infinite);
    this.effects.update(dt);

    if (this.state === 'lobby') {
      this.lobbyYaw += dt * 0.35;
      if (this.lobbyHeroMesh) this.lobbyHeroMesh.rotation.y = this.lobbyYaw;
      this.camera.position.set(0, 6.2, 4.5);
      this.camera.lookAt(0, 5.4, 0);
    } else if (this.state === 'playing' && this.player) {
      this._updatePlayer(dt);
      if (this.playType === 'ai') this._updateAI(dt);
      this._updateGrenades(dt);
      this._updateHUD();
    }

    this.composer.render();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new DaBaoGeGame();
});
