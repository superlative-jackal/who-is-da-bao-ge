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

    this.heroModels = {};
    this.grenadeVM = this._buildGrenadeViewmodel();
    this.swordVM = this._buildSwordViewmodel();

    this.lobbyStage = new THREE.Group();
    this.lobbyStage.position.set(0, 4.45, 0);
    this.scene.add(this.lobbyStage);
    this.lobbyHeroMesh = null;
    this.lobbyYaw = 0.25;
    this.isDraggingLobby = false;
    this.lastDragX = 0;

    this.keys = {};
    this.isPointerLocked = false;
    this.isAiming = false;
    this.touchEnabled = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.joyVec = { x: 0, y: 0 };

    this.player = null;
    this.ai = null;
    this.remotePlayers = new Map();
    this.grenades = [];
    this.cameraShake = 0;
    this.isTPS = false;
    this.timeStopped = false;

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

  _buildSwordViewmodel() {
    const g = new THREE.Group();
    const hilt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.22, 10),
      new THREE.MeshStandardMaterial({ color: 0x1a2030, metalness: 0.7, roughness: 0.3 })
    );
    const guard = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.025, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xff9a2e, emissive: 0xff7b1c, emissiveIntensity: 0.9 })
    );
    guard.position.y = 0.11;
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.78, 0.012),
      new THREE.MeshStandardMaterial({ color: 0xdff8ff, emissive: 0x2de2ff, emissiveIntensity: 1.8, metalness: 0.9, roughness: 0.1 })
    );
    blade.position.y = 0.50;
    g.add(hilt, guard, blade);
    g.position.set(0.36, -0.34, -0.48);
    g.rotation.set(-0.45, 0.15, 0.2);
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
      new THREE.CylinderGeometry(1.4, 1.6, 0.2, 28),
      new THREE.MeshStandardMaterial({ color: 0x10182a, metalness: 0.6, roughness: 0.3 })
    );
    ped.position.y = -0.1;
    this.lobbyStage.add(ped);

    this.lobbyRing = new THREE.Mesh(
      new THREE.RingGeometry(1.42, 1.56, 40),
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

    // Larger hero scale so characters stand out clearly in the giant 306 dorm!
    group.scale.setScalar(1.38);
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

    $('btn-timestop').addEventListener('click', () => this._toggleTimeStop());
    $('wpill-1').addEventListener('click', () => this._switchSlot(1));
    $('wpill-2').addEventListener('click', () => this._switchSlot(2));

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
        this.isAiming = false;
        this.state = 'paused';
        $('pause-modal').classList.remove('hidden');
      } else if (this.isPointerLocked && this.state === 'paused') {
        this.state = 'playing';
        $('pause-modal').classList.add('hidden');
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing' || !this.isPointerLocked || !this.player || this.timeStopped) return;
      const sens = this.isAiming ? 0.0012 : 0.0021;
      this.player.yaw -= e.movementX * sens;
      this.player.pitch -= e.movementY * sens;
      this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch));
    });

    window.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing' || this.touchEnabled || !this.isPointerLocked) return;
      if (e.button === 0) this._handlePrimaryAttack();
      if (e.button === 2) this.isAiming = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.isAiming = false;
    });
    window.addEventListener('contextmenu', (e) => {
      if (this.state !== 'lobby') e.preventDefault();
    });

    window.addEventListener('wheel', (e) => {
      if (this.state !== 'playing' || !this.player || this.modeId !== 'limited') return;
      this._switchSlot(this.player.slot === 1 ? 2 : 1);
    });

    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (this.state !== 'playing') return;
      if (e.code === 'KeyT' && this.playType === 'online' && this.isHost) this._toggleTimeStop();
      if (this.timeStopped) return;
      if (e.code === 'Space') this._tryJump();
      if (e.code === 'KeyS') this._tryDash();
      if (e.code === 'KeyG') this._throwGrenade();
      if (e.code === 'KeyV') this._toggleView();
      if (e.code === 'Digit1') this._switchSlot(1);
      if (e.code === 'Digit2' && this.modeId === 'limited') this._switchSlot(2);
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
      if (!this.player || this.timeStopped) return;
      for (const t of e.changedTouches) {
        if (t.identifier !== aimTouchId) continue;
        const dx = t.clientX - lastAim.x;
        const dy = t.clientY - lastAim.y;
        lastAim = { x: t.clientX, y: t.clientY };
        const sens = this.isAiming ? 0.003 : 0.0055;
        this.player.yaw -= dx * sens;
        this.player.pitch -= dy * (sens * 0.82);
        this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch));
      }
    }, { passive: false });

    $('tbtn-aim').addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.isAiming = !this.isAiming;
      $('tbtn-aim').classList.toggle('active', this.isAiming);
    });
    $('tbtn-swap').addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.player && this.modeId === 'limited') {
        this._switchSlot(this.player.slot === 1 ? 2 : 1);
      }
    });
    $('tbtn-jump').addEventListener('touchstart', (e) => { e.preventDefault(); if (!this.timeStopped) this._tryJump(); });
    $('tbtn-dash').addEventListener('touchstart', (e) => { e.preventDefault(); if (!this.timeStopped) this._tryDash(); });
    $('tbtn-throw').addEventListener('touchstart', (e) => { e.preventDefault(); if (!this.timeStopped) this._handlePrimaryAttack(); });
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
        this._wsSend({ type: 'select_hero', hero: HEROES[this.selectedHeroIdx].id });
      } else if (msg.type === 'kicked') {
        alert('你已被房主移出房间');
        this.ws.close();
        this.ws = null;
        this.returnToLobby();
        this._setPlayType('ai');
      } else if (msg.type === 'room_state') {
        this.isHost = msg.hostId === this.myPid;
        this.modeId = msg.mode;
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === this.modeId));
        this._updateModeUI();
        $('room-count').textContent = msg.players.length;
        $('room-status-hint').textContent = this.isHost ? '你是房主，可随时开始或踢人！' : '等待房主开始对局...';
        $('btn-deploy').disabled = !this.isHost;

        const listEl = $('room-players');
        listEl.innerHTML = '';
        for (const pl of msg.players) {
          const h = HEROES.find((x) => x.id === pl.hero) || HEROES[0];
          const div = document.createElement('div');
          div.className = 'rp-item';
          const kickBtn = (this.isHost && !pl.isHost) ? `<button class="btn-kick" data-pid="${pl.id}">踢出</button>` : '';
          div.innerHTML = `<div class="rp-left"><img src="${h.portrait}" /><span>${pl.name} (${h.shortName})${pl.isHost ? ' 👑' : ''}</span></div>${kickBtn}`;
          if (kickBtn) {
            div.querySelector('.btn-kick').addEventListener('click', () => {
              this._wsSend({ type: 'kick', targetId: pl.id });
            });
          }
          listEl.appendChild(div);
        }
        this._syncRemoteRoster(msg.players);
      } else if (msg.type === 'match_start') {
        this.modeId = msg.mode;
        this.startMatch();
      } else if (msg.type === 'time_stop') {
        this.timeStopped = !!msg.active;
        $('timestop-banner').classList.toggle('hidden', !this.timeStopped);
        if ($('btn-timestop')) $('btn-timestop').textContent = this.timeStopped ? '▶ 解除时停' : '⏸ 时停';
      } else if (msg.type === 'match_over') {
        this._showRankingsModal(msg.rankings || []);
      } else if (msg.type === 'state') {
        const rp = this.remotePlayers.get(msg.from);
        if (rp) {
          if (!rp.inMatch) {
            rp.inMatch = true;
            this.scene.add(rp.group);
          }
          rp.group.position.set(msg.x, msg.y, msg.z);
          rp.group.rotation.y = msg.yaw + Math.PI;
          rp.hp = msg.hp;
          rp.kills = msg.kills ?? rp.kills;
          rp.deaths = msg.deaths ?? rp.deaths;
        }
      } else if (msg.type === 'throw_nade') {
        this._spawnGrenade(
          new THREE.Vector3(msg.x, msg.y, msg.z),
          new THREE.Vector3(msg.vx, msg.vy, msg.vz),
          msg.from
        );
      } else if (msg.type === 'sword_slash') {
        const pPos = new THREE.Vector3(msg.x, msg.y + 1.0, msg.z);
        this.effects.addShockwave(pPos, 0x2de2ff, 4.2, 0.25);
      } else if (msg.type === 'damage' && msg.target === this.myPid) {
        this._damagePlayer(msg.amount, msg.from);
      } else if (msg.type === 'kill') {
        if (msg.killer === this.myPid && this.player) {
          this.player.kills++;
          this.audio.playKill();
          this._announce('+1 击杀！', `当前击杀: ${this.player.kills}`, '#2eff9c');
          if (this.modeId === 'infinite' && this.player.kills >= 10) {
            this._triggerOnlineMatchOver();
          }
        }
      } else if (msg.type === 'leave_match') {
        const rp = this.remotePlayers.get(msg.from);
        if (rp) {
          rp.inMatch = false;
          this.scene.remove(rp.group);
        }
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
      const existing = this.remotePlayers.get(pl.id);
      if (!existing) {
        const group = this.heroModels[h.id].clone();
        if (this.state === 'playing') this.scene.add(group);
        this.remotePlayers.set(pl.id, {
          id: pl.id, hero: h, name: pl.name, group,
          hp: GAME_MODES[this.modeId].maxHp, kills: 0, deaths: 0,
          inMatch: this.state === 'playing',
        });
      } else if (existing.hero.id !== h.id) {
        // Fix: update 3D model immediately when remote player changes hero!
        const prevPos = existing.group.position.clone();
        const prevRot = existing.group.rotation.y;
        this.scene.remove(existing.group);
        const newGroup = this.heroModels[h.id].clone();
        newGroup.position.copy(prevPos);
        newGroup.rotation.y = prevRot;
        existing.hero = h;
        existing.group = newGroup;
        if (existing.inMatch && this.state === 'playing') this.scene.add(newGroup);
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
    this.lobbyHeroMesh.scale.setScalar(1.45);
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

  _toggleTimeStop() {
    if (this.playType !== 'online' || !this.isHost) return;
    this._wsSend({ type: 'time_stop', active: !this.timeStopped });
  }

  startMatch() {
    this.audio.ensure();
    if ($('chk-bgm').checked) this.audio.startBGM();

    this.state = 'playing';
    this.timeStopped = false;
    this.isAiming = false;
    $('timestop-banner').classList.add('hidden');
    this.lobbyStage.visible = false;
    $('lobby-ui').classList.add('hidden');
    $('gameover-modal').classList.add('hidden');
    $('pause-modal').classList.add('hidden');
    $('game-hud').classList.remove('hidden');
    $('touch-controls').classList.toggle('hidden', !this.touchEnabled);
    $('btn-timestop').classList.toggle('hidden', !(this.playType === 'online' && this.isHost));
    $('btn-timestop').textContent = '⏸ 时停';

    this.effects.clear();
    for (const g of this.grenades) this.scene.remove(g.mesh);
    this.grenades.length = 0;

    if (this.ai && this.ai.group) { this.scene.remove(this.ai.group); this.ai = null; }
    if (this.player?.tpsModel) this.scene.remove(this.player.tpsModel);
    this.camera.remove(this.grenadeVM);
    this.camera.remove(this.swordVM);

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
      regenDelay: 0,
      grenades: mode.startGrenades,
      slot: 1, // 1: Grenade, 2: Longsword (limited mode)
      throwCd: 0,
      swordCd: 0,
      swordSwing: 0,
      dashCd: 0,
      dashTimer: 0,
      dashDir: new THREE.Vector3(),
      kills: 0,
      deaths: 0,
      tpsModel,
    };

    // Ensure remote players are visible in new match
    for (const rp of this.remotePlayers.values()) {
      rp.kills = 0;
      rp.deaths = 0;
      rp.hp = mode.maxHp;
      rp.inMatch = true;
      this.scene.add(rp.group);
    }

    this.camera.add(this.grenadeVM);
    this.camera.add(this.swordVM);
    this._switchSlot(1);

    $('limited-weapons').classList.toggle('hidden', mode.infinite);
    if ($('tbtn-swap')) $('tbtn-swap').classList.toggle('hidden', mode.infinite);

    this.arena.setPickupsVisible(!mode.infinite);
    $('hud-mode-label').textContent = mode.label;
    $('hud-room-label').textContent = this.playType === 'online' ? `联机房间 ${this.roomId}` : `人机 1V1 (${DIFFICULTIES[this.difficulty].label})`;
    $('hud-ctrl-hint').textContent = mode.infinite
      ? 'WAD移动 · 空格跳 · S冲刺 · 右键瞄准 · 先10杀获胜'
      : 'WAD移动 · 空格跳 · S冲刺 · 右键瞄准 · 1手雷/2长剑';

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

    this._announce('谁是大爆哥！', mode.infinite ? '无限手雷 · 率先 10 杀夺冠！' : '有限手雷 · 副武器长剑已就绪！', '#ff9a2e');
    if (!this.touchEnabled) this._requestLock();
  }

  _switchSlot(slot) {
    if (!this.player) return;
    if (this.modeId !== 'limited' && slot === 2) slot = 1;
    this.player.slot = slot;
    $('wpill-1').classList.toggle('active', slot === 1);
    $('wpill-2').classList.toggle('active', slot === 2);
    if ($('tbtn-throw')) $('tbtn-throw').textContent = slot === 2 ? '🗡 挥剑' : '💣 丢雷';
    this._applyViewMode();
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
      regenDelay: 0,
      kills: 0,
      deaths: 0,
      strafeDir: 1,
      strafeTimer: 1.4,
      throwTimer: 1.5,
    };
  }

  _applyViewMode() {
    if (!this.player) return;
    this.grenadeVM.visible = !this.isTPS && this.player.slot === 1;
    this.swordVM.visible = !this.isTPS && this.player.slot === 2;
    if (this.player.tpsModel) this.player.tpsModel.visible = this.isTPS;
  }

  _toggleView() {
    this.isTPS = !this.isTPS;
    this._applyViewMode();
  }

  returnToLobby() {
    if (document.pointerLockElement) document.exitPointerLock();
    if (this.playType === 'online' && this.state !== 'lobby') {
      this._wsSend({ type: 'leave_match' });
    }
    this.state = 'lobby';
    this.timeStopped = false;
    this.isAiming = false;
    this.audio.stopBGM();
    if (this.ai?.group) { this.scene.remove(this.ai.group); this.ai = null; }
    if (this.player?.tpsModel) this.scene.remove(this.player.tpsModel);
    for (const rp of this.remotePlayers.values()) {
      rp.inMatch = false;
      this.scene.remove(rp.group);
    }
    this.camera.remove(this.grenadeVM);
    this.camera.remove(this.swordVM);
    this.lobbyStage.visible = true;
    $('game-hud').classList.add('hidden');
    $('pause-modal').classList.add('hidden');
    $('gameover-modal').classList.add('hidden');
    $('timestop-banner').classList.add('hidden');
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

  _handlePrimaryAttack() {
    if (!this.player || this.timeStopped) return;
    if (this.player.slot === 2 && this.modeId === 'limited') {
      this._swingSword();
    } else {
      this._throwGrenade();
    }
  }

  _swingSword() {
    const p = this.player;
    if (p.swordCd > 0) return;
    p.swordCd = 0.45;
    p.swordSwing = 1.0;
    this.audio.playKnifeSlash();

    const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const slashCenter = p.pos.clone().addScaledVector(fwd, 1.8);
    slashCenter.y += 1.0;
    this.effects.addShockwave(slashCenter, 0x2de2ff, 4.0, 0.22);

    if (this.playType === 'online') {
      this._wsSend({ type: 'sword_slash', x: slashCenter.x, y: p.pos.y, z: slashCenter.z });
    }

    const dmg = 55;
    const range = 4.5;

    if (this.ai && this.ai.hp > 0 && this.ai.group.position.distanceTo(p.pos) <= range) {
      this._damageAI(dmg, this.ai.group.position);
    }

    for (const [pid, rp] of this.remotePlayers.entries()) {
      if (rp.inMatch && rp.group.position.distanceTo(p.pos) <= range) {
        this._wsSend({ type: 'damage', target: pid, amount: dmg });
        this._flashHitmarker();
        this.effects.spawnFloatingDamage(rp.group.position.clone().add(new THREE.Vector3(0, 1.6, 0)), dmg, true, this.camera);
      }
    }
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
    this.grenades.push({ mesh, vel, life: 1.25, owner });
  }

  _detonateGrenade(g) {
    const pos = g.mesh.position.clone();
    const mode = GAME_MODES[this.modeId];
    this.scene.remove(g.mesh);
    this.effects.addHugeExplosion(pos, 0xff6b1a);
    this.audio.playHugeExplosion();
    this.cameraShake = Math.max(this.cameraShake, 0.5);

    if (g.owner === 'me') {
      if (this.ai) {
        const d = this.ai.group.position.distanceTo(pos);
        if (d < mode.nadeRadius) {
          const dmg = mode.nadeDamage * (1 - (d / mode.nadeRadius) * 0.45);
          this._damageAI(dmg, pos);
        }
      }
      for (const [pid, rp] of this.remotePlayers.entries()) {
        if (!rp.inMatch) continue;
        const d = rp.group.position.distanceTo(pos);
        if (d < mode.nadeRadius) {
          const dmg = mode.nadeDamage * (1 - (d / mode.nadeRadius) * 0.45);
          this._wsSend({ type: 'damage', target: pid, amount: dmg });
          this._flashHitmarker();
          this.effects.spawnFloatingDamage(rp.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)), dmg, false, this.camera);
        }
      }
    }

    const dp = this.player.pos.distanceTo(pos);
    if (dp < mode.nadeRadius) {
      const mult = g.owner === 'me' ? 0.35 : 1.0;
      const dmg = mode.nadeDamage * mult * (1 - (dp / mode.nadeRadius) * 0.45);
      this._damagePlayer(dmg, g.owner);
    }
  }

  _damageAI(dmg, hitPos) {
    if (!this.ai || this.ai.hp <= 0) return;
    this.ai.regenDelay = 5.0;
    this.ai.hp = Math.max(0, this.ai.hp - dmg);
    this.audio.playHit(false);
    this._flashHitmarker();
    this.effects.spawnFloatingDamage(this.ai.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)), dmg, dmg >= 50, this.camera);
    if (this.ai.hp <= 0) {
      this.player.kills++;
      this.ai.deaths++;
      this.audio.playKill();
      this._announce('BOOM! 淘汰对手', `${this.player.kills} : ${this.ai.kills}`, '#2eff9c');
      const winTarget = this.modeId === 'infinite' ? 10 : 3;
      if (this.player.kills >= winTarget) {
        this._showRankingsModal([
          { name: `${this.player.hero.shortName} (我)`, portrait: this.player.hero.portrait, kills: this.player.kills, deaths: this.player.deaths },
          { name: `${this.ai.hero.shortName} (AI)`, portrait: this.ai.hero.portrait, kills: this.ai.kills, deaths: this.ai.deaths },
        ]);
      } else {
        this.ai.hp = this.ai.maxHp;
        this.ai.group.position.copy(this.arena.spawnPoints[1]);
      }
    }
  }

  _damagePlayer(dmg, attacker) {
    const p = this.player;
    if (this.state !== 'playing') return;
    p.regenDelay = 5.0;
    p.hp = Math.max(0, p.hp - dmg);
    const vig = $('damage-vignette');
    vig.classList.add('active');
    setTimeout(() => vig.classList.remove('active'), 180);

    if (p.hp <= 0) {
      p.deaths++;
      if (this.playType === 'online' && typeof attacker === 'number') {
        this._wsSend({ type: 'kill', killer: attacker, victim: this.myPid });
      }
      if (this.playType === 'ai' && this.ai) {
        this.ai.kills++;
        const winTarget = this.modeId === 'infinite' ? 10 : 3;
        if (this.ai.kills >= winTarget) {
          this._showRankingsModal([
            { name: `${this.ai.hero.shortName} (AI)`, portrait: this.ai.hero.portrait, kills: this.ai.kills, deaths: this.ai.deaths },
            { name: `${this.player.hero.shortName} (我)`, portrait: this.player.hero.portrait, kills: this.player.kills, deaths: this.player.deaths },
          ]);
          return;
        }
      }
      const mode = GAME_MODES[this.modeId];
      p.hp = mode.maxHp;
      p.grenades = mode.startGrenades;
      p.pos.copy(this.arena.spawnPoints[Math.floor(Math.random() * 4)]);
      this._announce('被炸飞啦！', '已重新部署进场', '#ff2e88');
    }
  }

  _triggerOnlineMatchOver() {
    const rankings = [
      { name: `${this.player.hero.shortName} (我)`, portrait: this.player.hero.portrait, kills: this.player.kills, deaths: this.player.deaths },
    ];
    for (const rp of this.remotePlayers.values()) {
      rankings.push({ name: rp.name, portrait: rp.hero.portrait, kills: rp.kills, deaths: rp.deaths });
    }
    rankings.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    this._wsSend({ type: 'match_over', rankings });
    this._showRankingsModal(rankings);
  }

  _showRankingsModal(rankings) {
    this.state = 'gameover';
    this.isAiming = false;
    if (document.pointerLockElement) document.exitPointerLock();

    const sorted = [...rankings].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    $('go-title').textContent = sorted[0]?.kills >= 10 ? `🏆 ${sorted[0].name} 率先 10 杀夺冠！` : '🏆 对局结束 · 排行榜';
    $('go-kills').textContent = this.player?.kills ?? 0;
    $('go-deaths').textContent = this.player?.deaths ?? 0;

    const listEl = $('go-rankings');
    listEl.innerHTML = '';
    sorted.forEach((r, i) => {
      const row = document.createElement('div');
      row.className = 'rank-row' + (i === 0 ? ' top1' : '');
      row.innerHTML = `
        <div class="rank-left">
          <span>#${i + 1}</span>
          <img src="${r.portrait}" />
          <span>${r.name}</span>
        </div>
        <div><b>${r.kills}</b> 杀 / ${r.deaths} 死</div>
      `;
      listEl.appendChild(row);
    });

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
    if (p.swordCd > 0) p.swordCd = Math.max(0, p.swordCd - dt);
    if (p.swordSwing > 0) p.swordSwing = Math.max(0, p.swordSwing - dt * 5.0);

    // Slow HP regeneration after 5s without taking damage
    if (p.regenDelay > 0) {
      p.regenDelay -= dt;
    } else if (p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.08 * dt);
    }

    const moveDir = this._getMoveDir();
    let spd = p.hero.speed;
    if (p.slot === 2) spd *= 1.15;
    if (this.isAiming) spd *= 0.55;

    if (p.dashTimer > 0) {
      p.dashTimer -= dt;
      p.vel.x = p.dashDir.x * p.hero.dash.power;
      p.vel.z = p.dashDir.z * p.hero.dash.power;
    } else {
      const accel = p.onGround ? 14 : 6;
      p.vel.x = THREE.MathUtils.lerp(p.vel.x, moveDir.x * spd, Math.min(1, accel * dt));
      p.vel.z = THREE.MathUtils.lerp(p.vel.z, moveDir.z * spd, Math.min(1, accel * dt));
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

    // Aim FOV Zoom
    const targetFov = this.isAiming ? 45 : 75;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, 14 * dt));
      this.camera.updateProjectionMatrix();
    }

    // Sword swing animation
    this.swordVM.rotation.set(-0.45 - p.swordSwing * 1.35, 0.15 + p.swordSwing * 0.7, 0.2);
    this.swordVM.position.set(0.36 - p.swordSwing * 0.18, -0.34, -0.48 - p.swordSwing * 0.15);

    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.8);
    const sx = (Math.random() - 0.5) * this.cameraShake * 0.45;
    const sy = (Math.random() - 0.5) * this.cameraShake * 0.45;
    const eye = new THREE.Vector3(p.pos.x + sx, p.pos.y + 1.65 + sy, p.pos.z);

    if (this.isTPS) {
      const back = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      this.camera.position.copy(eye).addScaledVector(back, 4.2);
      this.camera.position.y += 0.7;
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
    if (ai.regenDelay > 0) ai.regenDelay -= dt;
    else if (ai.hp < ai.maxHp) ai.hp = Math.min(ai.maxHp, ai.hp + ai.maxHp * 0.08 * dt);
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
    const r = 0.24;
    const restitution = 0.45;
    const steps = 4;
    const sdt = dt / steps;

    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.life -= dt;
      const pos = g.mesh.position;

      for (let st = 0; st < steps; st++) {
        g.vel.y -= 22 * sdt;
        pos.addScaledVector(g.vel, sdt);

        // Floor collision & rolling friction decay
        if (pos.y < r) {
          pos.y = r;
          g.vel.y = Math.abs(g.vel.y) > 1.2 ? -g.vel.y * restitution : 0;
          const drag = Math.exp(-5.2 * sdt);
          g.vel.x *= drag;
          g.vel.z *= drag;
          if (Math.hypot(g.vel.x, g.vel.z) < 0.35) {
            g.vel.x = 0;
            g.vel.z = 0;
          }
        }

        // Arena perimeter walls
        if (pos.x > 33 - r) { pos.x = 33 - r; g.vel.x = -Math.abs(g.vel.x) * restitution; }
        if (pos.x < -33 + r) { pos.x = -33 + r; g.vel.x = Math.abs(g.vel.x) * restitution; }
        if (pos.z > 28 - r) { pos.z = 28 - r; g.vel.z = -Math.abs(g.vel.z) * restitution; }
        if (pos.z < -28 + r) { pos.z = -28 + r; g.vel.z = Math.abs(g.vel.z) * restitution; }

        // Solid dorm furniture/bunks/table/stools AABB collision
        for (const box of this.arena.colliders) {
          if (
            pos.x + r > box.min.x && pos.x - r < box.max.x &&
            pos.y + r > box.min.y && pos.y - r < box.max.y &&
            pos.z + r > box.min.z && pos.z - r < box.max.z
          ) {
            const ox1 = (box.max.x + r) - pos.x;
            const ox2 = pos.x - (box.min.x - r);
            const oy1 = (box.max.y + r) - pos.y;
            const oy2 = pos.y - (box.min.y - r);
            const oz1 = (box.max.z + r) - pos.z;
            const oz2 = pos.z - (box.min.z - r);
            const minPen = Math.min(ox1, ox2, oy1, oy2, oz1, oz2);

            if (minPen === oy1) {
              pos.y = box.max.y + r;
              g.vel.y = Math.abs(g.vel.y) > 1.0 ? Math.abs(g.vel.y) * restitution : 0;
              g.vel.x *= 0.88;
              g.vel.z *= 0.88;
            } else if (minPen === oy2) {
              pos.y = box.min.y - r;
              g.vel.y = -Math.abs(g.vel.y) * restitution;
            } else if (minPen === ox1) {
              pos.x = box.max.x + r;
              g.vel.x = Math.abs(g.vel.x) * restitution;
            } else if (minPen === ox2) {
              pos.x = box.min.x - r;
              g.vel.x = -Math.abs(g.vel.x) * restitution;
            } else if (minPen === oz1) {
              pos.z = box.max.z + r;
              g.vel.z = Math.abs(g.vel.z) * restitution;
            } else {
              pos.z = box.min.z - r;
              g.vel.z = -Math.abs(g.vel.z) * restitution;
            }
          }
        }
      }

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

    const sb = $('scoreboard-bar');
    sb.innerHTML = '';
    const chips = [{ name: `${p.hero.shortName}(我)`, img: p.hero.portrait, hp: p.hp / p.maxHp, k: p.kills }];
    if (this.ai) chips.push({ name: `${this.ai.hero.shortName}(AI)`, img: this.ai.hero.portrait, hp: this.ai.hp / this.ai.maxHp, k: this.ai.kills });
    for (const rp of this.remotePlayers.values()) {
      if (!rp.inMatch) continue;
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
    ctx.beginPath(); ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2); ctx.stroke();

    const cos = Math.cos(this.player.yaw), sin = Math.sin(this.player.yaw), scale = 1.3;
    const targets = [];
    if (this.ai) targets.push(this.ai.group.position);
    for (const rp of this.remotePlayers.values()) {
      if (rp.inMatch) targets.push(rp.group.position);
    }

    for (const pos of targets) {
      const dx = pos.x - this.player.pos.x, dz = pos.z - this.player.pos.z;
      const rx = (dx * cos - dz * sin) * scale, ry = (dx * sin + dz * cos) * scale;
      const d = Math.hypot(rx, ry);
      const cl = d > cx - 4 ? (cx - 4) / d : 1;
      ctx.fillStyle = '#ff2e55';
      ctx.beginPath(); ctx.arc(cx + rx * cl, cy + ry * cl, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#2eff9c';
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();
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

    if (!this.timeStopped) {
      this.arena.update(dt, this.elapsed, !GAME_MODES[this.modeId].infinite);
      this.effects.update(dt);
    }

    if (this.state === 'lobby') {
      this.lobbyYaw += dt * 0.35;
      if (this.lobbyHeroMesh) this.lobbyHeroMesh.rotation.y = this.lobbyYaw;
      this.camera.position.set(0, 6.4, 4.7);
      this.camera.lookAt(0, 5.5, 0);
    } else if (this.state === 'playing' && this.player) {
      if (!this.timeStopped) {
        this._updatePlayer(dt);
        if (this.playType === 'ai') this._updateAI(dt);
        this._updateGrenades(dt);
      }
      this._updateHUD();
    }

    this.composer.render();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new DaBaoGeGame();
});
