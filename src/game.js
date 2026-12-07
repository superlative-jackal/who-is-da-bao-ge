import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

import { HEROES, GAME_MODES, DIFFICULTIES } from './heroes.js';
import { GiantDormArena } from './dorm_arena.js';
import { EffectsManager } from './effects.js';
import { SoundEngine } from './audio.js';

const $ = (id) => document.getElementById(id);

class DaBaoGeGame {
  constructor() {
    this.state = 'lobby';
    this.modeId = 'limited';
    this.playType = 'ai';
    this.difficulty = 'normal';
    this.selectedHeroIdx = 0;
    this.aiHeroChoice = 'random';
    this.playerName = localStorage.getItem('dabao_name') || '大爆哥';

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
      0.35,
      0.3,
      0.86
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this._setupLights();

    this.effects = new EffectsManager(this.scene);
    this.arena = new GiantDormArena(this.scene);
    this.arena.build();

    this.heroModels = {};
    this.gunVMs = {};
    this.gunVMLeft = {};
    this.grenadeVMs = {};
    this.swordVMs = {};
    this.swordVMLeft = {};
    this.sniperVM = this._buildSniperViewmodel();
    this.rpgVM = this._buildRpgViewmodel();
    this.shotgunVM = this._buildShotgunViewmodel();
    this.gatlingVM = this._buildGatlingViewmodel();

    this.lobbyStage = new THREE.Group();
    this.lobbyStage.position.set(0, 4.45, 0);
    this.scene.add(this.lobbyStage);
    this.lobbyHeroMesh = null;
    this.lobbyYaw = 0.25;
    this.lobbyPitch = 0.05;
    this.lobbyPanX = 0;
    this.lobbyPanY = 0;
    this.lobbyAutoRotate = true;
    this.lobbyZoom = 1.0;
    this.isDraggingLobby = false;
    this.lobbyDragBtn = 0;
    this.lastDragX = 0;
    this.lastDragY = 0;

    this.keys = {};
    this.mouseDown = false;
    this.isPointerLocked = false;
    this.isAiming = false;
    this.touchEnabled = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.joyVec = { x: 0, y: 0 };
    this.keybinds = this._loadKeybinds();

    this.player = null;
    this.ai = null;
    this.remotePlayers = new Map();
    this.decoys = [];
    this.grenades = [];
    this.rockets = [];
    this.cameraShake = 0;
    this.viewMode = 0; // 0: 1st person, 1: 3rd person, 2: 2nd person

    this.timeStopped = false;
    this.timeStopHostId = null;
    this.localFreezeTimer = 0;
    this.matchActive = true;
    this.ceremonyActive = false;
    this.globalTopKills = 0;
    this.editingLayout = false;
    this.cursorUnlocked = false;
    this.mapExpanded = false;
    $('tactical-map-overlay').classList.add('hidden');
    $('btn-free-cursor').classList.remove('active');
    this.mapExpanded = false;
    this.rightDownAt = 0;
    this.format = 'ffa'; // 'ffa' | 'duel' | 'team'
    this.myRole = 'fighter'; // 'fighter' | 'spectator'
    this.myTeam = 'red'; // 'red' | 'blue'
    this.teamWins = { red: 0, blue: 0 };
    this.specIndex = 0;
    this.nadePreviewDots = this._buildNadePreview();

    this.ws = null;
    this.myPid = null;
    this.isHost = false;
    this.roomMatchActive = false;
    this.roomId = this._getInitialRoomCode();
    this.netSyncTimer = 0;

    this.raycaster = new THREE.Raycaster();
    this.clock = new THREE.Clock();
    this.elapsed = 0;

    this._loadHeroAssets();
    this.arena.setPickupsVisible(false);
    this._initUI();
    this._initTouchControls();
    this._initLayoutEditor();
    this._initKeybindEditor();
    this._selectHero(0);
    this._updateModeUI();
    this._loop();
  }

  _loadKeybinds() {
    const def = {
      forward: 'KeyW', backward: 'KeyS', left: 'KeyA', right: 'KeyD',
      jump: 'Space', dash: 'ShiftLeft', skill: 'KeyF', swap: 'KeyQ', reload: 'KeyR', interact: 'KeyE', prone: 'KeyC',
    };
    try {
      return { ...def, ...JSON.parse(localStorage.getItem('dabao_pc_keys_v2') || '{}') };
    } catch (_) {
      return def;
    }
  }

  _buildRpgViewmodel() {
    const g = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.72, 12), new THREE.MeshStandardMaterial({ color: 0x4c5e38, roughness: 0.5 }));
    tube.rotation.x = Math.PI / 2;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 12), new THREE.MeshStandardMaterial({ color: 0xd9381e, roughness: 0.4 }));
    head.rotation.x = -Math.PI / 2;
    head.position.z = -0.44;
    g.add(tube, head);
    g.position.set(0.28, -0.25, -0.45);
    return g;
  }

  _buildShotgunViewmodel() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.52), new THREE.MeshStandardMaterial({ color: 0x6b3e26, roughness: 0.6 }));
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.46, 10), new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.7 }));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -0.35);
    g.add(body, barrel);
    g.position.set(0.28, -0.24, -0.46);
    return g;
  }

  _buildGatlingViewmodel() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.38), new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.7 }));
    g.add(body);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x8ea0b8, metalness: 0.85 }));
      b.rotation.x = Math.PI / 2;
      b.position.set(Math.cos(a) * 0.035, Math.sin(a) * 0.035, -0.36);
      g.add(b);
    }
    g.position.set(0.3, -0.26, -0.45);
    return g;
  }

  _buildSniperViewmodel() {
    const g = new THREE.Group();
    const camo = new THREE.MeshStandardMaterial({ color: 0x3b5e2b, roughness: 0.45 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x161d14, metalness: 0.7 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.11, 0.65), camo);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.55, 8), dark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.55);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.22, 8), dark);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.09, -0.05);
    g.add(body, barrel, scope);
    g.position.set(0.28, -0.25, -0.52);
    return g;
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

  _buildGunViewmodel(colorInt, side = 1) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.10, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x1e2536, metalness: 0.7, roughness: 0.3 })
    );
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.066, 0.024, 0.34),
      new THREE.MeshBasicMaterial({ color: colorInt })
    );
    strip.position.y = 0.03;
    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.12, 0.07),
      new THREE.MeshStandardMaterial({ color: 0x111520 })
    );
    grip.position.set(0, -0.08, 0.12);
    g.add(body, strip, grip);
    g.position.set(side * 0.28, -0.24, -0.46);
    return g;
  }

  _buildGrenadeViewmodel(colorInt = 0x8aa856) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0x4b5d34, roughness: 0.5, metalness: 0.35 })
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.078, 0.014, 8, 20),
      new THREE.MeshBasicMaterial({ color: colorInt })
    );
    ring.rotation.x = Math.PI / 2;
    g.add(body, ring);
    g.position.set(0.30, -0.26, -0.45);
    return g;
  }

  _buildSwordViewmodel(colorInt = 0x2de2ff, side = 1) {
    const g = new THREE.Group();
    const hilt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.22, 10),
      new THREE.MeshStandardMaterial({ color: 0x1a2030, metalness: 0.7, roughness: 0.3 })
    );
    const guard = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.025, 0.04),
      new THREE.MeshStandardMaterial({ color: colorInt, emissive: colorInt, emissiveIntensity: 1.0 })
    );
    guard.position.y = 0.11;
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.78, 0.012),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: colorInt, emissiveIntensity: 2.0, metalness: 0.9, roughness: 0.1 })
    );
    blade.position.y = 0.50;
    g.add(hilt, guard, blade);
    g.position.set(side * 0.34, -0.34, -0.48);
    g.rotation.set(-0.45, side * 0.15, side * 0.2);
    return g;
  }

  _buildNadePreview() {
    const dots = [];
    const geo = new THREE.SphereGeometry(0.08, 8, 8);
    const mat = new THREE.MeshBasicMaterial({ color: 0x99cc44, transparent: true, opacity: 0.75 });
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.scene.add(m);
      dots.push(m);
    }
    return dots;
  }

  _makeNameSprite(name, colorHex = '#ffffff', kills = 0, hp = 100, maxHp = 100, isTop = false, delta = 0) {
    const c = document.createElement('canvas');
    c.width = 300;
    c.height = 88;
    const ctx = c.getContext('2d');
    ctx.fillStyle = isTop ? 'rgba(42, 30, 4, 0.85)' : 'rgba(8, 12, 24, 0.78)';
    ctx.roundRect(8, 6, 284, 74, 10);
    ctx.fill();
    ctx.strokeStyle = isTop ? '#ffd447' : colorHex;
    ctx.lineWidth = isTop ? 4 : 3;
    ctx.stroke();
    ctx.fillStyle = isTop ? '#ffd447' : '#ffffff';
    ctx.font = 'bold 21px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = isTop ? `👑 ${name} · ${kills}杀` : `${name} · ${kills}杀`;
    ctx.fillText(label, 150, 26);

    // Overhead HP bar + live HP number & delta
    const pct = Math.max(0, Math.min(1, hp / (maxHp || 100)));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(22, 48, 168, 14);
    ctx.fillStyle = pct > 0.4 ? '#2eff9c' : '#ff2e55';
    ctx.fillRect(22, 48, 168 * pct, 14);

    ctx.font = 'bold 16px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${Math.ceil(hp)}`, 196, 55);
    if (delta !== 0) {
      ctx.fillStyle = delta > 0 ? '#2eff9c' : '#ff3b5c';
      ctx.fillText(delta > 0 ? `+${delta}` : `${delta}`, 236, 55);
    }

    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
    const sp = new THREE.Sprite(mat);
    sp.name = 'NameTag';
    sp.scale.set(1.98, 0.58, 1);
    sp.position.y = 2.25;
    return sp;
  }

  _updateOverheadTag(group, name, colorHex, kills, hp, maxHp, isTop, delta = 0) {
    if (!group) return;
    const old = group.getObjectByName('NameTag');
    if (old) {
      if (old.material.map) old.material.map.dispose();
      old.material.dispose();
      group.remove(old);
    }
    group.add(this._makeNameSprite(name, colorHex, kills, hp, maxHp, isTop, delta));
    const gold = group.getObjectByName('GoldAura');
    if (gold) gold.visible = isTop;
  }

  _loadHeroAssets() {
    const texLoader = new THREE.TextureLoader();
    const mmdLoader = new MMDLoader();
    for (const h of HEROES) {
      if (h.pmxPath) {
        const placeholder = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.36, 1.8, 16),
          new THREE.MeshStandardMaterial({ color: h.colorInt, emissive: h.colorInt, emissiveIntensity: 0.4, transparent: true, opacity: 0.7 })
        );
        body.position.y = 0.9;
        placeholder.add(body);
        this._attachHeroAttachments(placeholder, h);
        this.heroModels[h.id] = placeholder;

        mmdLoader.load(h.pmxPath, (mesh) => {
          const box = new THREE.Box3().setFromObject(mesh);
          const hSize = Math.max(0.1, box.max.y - box.min.y);
          const sc = 2.55 / hSize;
          mesh.scale.setScalar(sc);
          mesh.position.y = -box.min.y * sc;
          const pmxGroup = new THREE.Group();
          pmxGroup.add(mesh);
          this._attachHeroAttachments(pmxGroup, h);
          this.heroModels[h.id] = pmxGroup;
          if (this.state === 'lobby' && HEROES[this.selectedHeroIdx]?.id === h.id) {
            this._selectHero(this.selectedHeroIdx);
          }
        }, undefined, (err) => {
          console.warn('PMX load failed for', h.id, err);
        });
      } else {
        const tex = texLoader.load(h.cutout);
        tex.colorSpace = THREE.SRGBColorSpace;
        this.heroModels[h.id] = this._buildPhoto3DHero(h, tex);
      }
      this.gunVMs[h.id] = this._buildGunViewmodel(h.colorInt, 1);
      this.gunVMLeft[h.id] = this._buildGunViewmodel(h.colorInt, -1);
      this.grenadeVMs[h.id] = this._buildGrenadeViewmodel(h.colorInt);
      this.swordVMs[h.id] = this._buildSwordViewmodel(h.colorInt, 1);
      this.swordVMLeft[h.id] = this._buildSwordViewmodel(h.colorInt, -1);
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

  _attachHeroAttachments(group, hero) {
    const hand = new THREE.Group();
    hand.name = 'HandWeapon';
    hand.position.set(-0.42, 1.32, 0.28);
    hand.rotation.y = Math.PI;

    const hg = this._buildGunViewmodel(hero.colorInt, 1);
    hg.name = 'HandGun'; hg.position.set(0, 0, 0); hg.scale.setScalar(1.65);
    const hn = this._buildGrenadeViewmodel(hero.colorInt);
    hn.name = 'HandNade'; hn.position.set(0, 0, 0); hn.scale.setScalar(2.0); hn.visible = false;
    const hs = this._buildSwordViewmodel(hero.colorInt, 1);
    hs.name = 'HandSword'; hs.position.set(0, 0, 0); hs.rotation.set(0.35, 0, 0); hs.scale.setScalar(1.6); hs.visible = false;
    const hsn = this._buildSniperViewmodel();
    hsn.name = 'HandSniper'; hsn.position.set(0, 0, -0.15); hsn.scale.setScalar(1.45); hsn.visible = false;
    const hrpg = this._buildRpgViewmodel();
    hrpg.name = 'HandRPG'; hrpg.position.set(0, 0, -0.1); hrpg.scale.setScalar(1.45); hrpg.visible = false;
    const hsh = this._buildShotgunViewmodel();
    hsh.name = 'HandShotgun'; hsh.position.set(0, 0, -0.1); hsh.scale.setScalar(1.45); hsh.visible = false;
    const hgt = this._buildGatlingViewmodel();
    hgt.name = 'HandGatling'; hgt.position.set(0, 0, -0.1); hgt.scale.setScalar(1.45); hgt.visible = false;

    hand.add(hg, hn, hs, hsn, hrpg, hsh, hgt);
    group.add(hand);

    const shieldSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 20, 16),
      new THREE.MeshBasicMaterial({ color: hero.colorInt, wireframe: true, transparent: true, opacity: 0.45 })
    );
    shieldSphere.name = 'ShieldBubble';
    shieldSphere.position.y = 1.35;
    shieldSphere.visible = false;
    group.add(shieldSphere);

    const goldAura = new THREE.Group();
    goldAura.name = 'GoldAura';
    const goldRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.25, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd447, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    goldRing.rotation.x = -Math.PI / 2;
    goldRing.position.y = 0.05;
    const goldLight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.15, 2.8, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd447, transparent: true, opacity: 0.22, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    goldLight.position.y = 1.4;
    goldAura.add(goldRing, goldLight);
    goldAura.visible = false;
    group.add(goldAura);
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
      opacity: 0.24,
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

    // Solid 3D Core Body & Head positioned BEHIND the front photo surface (z=-0.14) so face is never blocked!
    const coreTorso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.20, 0.84, 14),
      new THREE.MeshStandardMaterial({ color: 0x1e2436, roughness: 0.6 })
    );
    coreTorso.position.set(0, 1.12, -0.14);
    group.add(coreTorso);

    const coreHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0x262c3e, roughness: 0.6 })
    );
    coreHead.position.set(0, 1.66, -0.12);
    group.add(coreHead);

    // 3rd-person Held Weapon (Right hand: -X when facing +Z!)
    const hand = new THREE.Group();
    hand.name = 'HandWeapon';
    hand.position.set(-0.36, 1.10, 0.28);
    hand.rotation.y = Math.PI;

    const hg = this._buildGunViewmodel(hero.colorInt, 1);
    hg.name = 'HandGun'; hg.position.set(0, 0, 0); hg.scale.setScalar(1.3);
    const hn = this._buildGrenadeViewmodel(hero.colorInt);
    hn.name = 'HandNade'; hn.position.set(0, 0, 0); hn.scale.setScalar(1.6); hn.visible = false;
    const hs = this._buildSwordViewmodel(hero.colorInt, 1);
    hs.name = 'HandSword'; hs.position.set(0, 0, 0); hs.rotation.set(0.35, 0, 0); hs.scale.setScalar(1.25); hs.visible = false;
    const hsn = this._buildSniperViewmodel();
    hsn.name = 'HandSniper'; hsn.position.set(0, 0, -0.12); hsn.scale.setScalar(1.25); hsn.visible = false;
    const hrpg = this._buildRpgViewmodel();
    hrpg.name = 'HandRPG'; hrpg.position.set(0, 0, -0.1); hrpg.scale.setScalar(1.25); hrpg.visible = false;
    const hsh = this._buildShotgunViewmodel();
    hsh.name = 'HandShotgun'; hsh.position.set(0, 0, -0.1); hsh.scale.setScalar(1.25); hsh.visible = false;
    const hgt = this._buildGatlingViewmodel();
    hgt.name = 'HandGatling'; hgt.position.set(0, 0, -0.1); hgt.scale.setScalar(1.25); hgt.visible = false;

    hand.add(hg, hn, hs, hsn, hrpg, hsh, hgt);
    group.add(hand);

    for (const side of [-1, 1]) {
      const legGrp = new THREE.Group();
      legGrp.name = side < 0 ? 'LegR' : 'LegL';
      legGrp.position.set(side * 0.15, 0.72, 0);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.095, 0.72, 12), pantsMat);
      leg.position.set(0, -0.34, 0);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.11, 0.26), bootMat);
      boot.position.set(0, -0.665, 0.04);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.156, 0.024, 0.27), neonMat);
      sole.position.set(0, -0.708, 0.04);
      legGrp.add(leg, boot, sole);
      group.add(legGrp);
    }

    // Invincibility / Shield Bubble (hidden by default)
    const shieldSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 20, 16),
      new THREE.MeshBasicMaterial({ color: hero.colorInt, wireframe: true, transparent: true, opacity: 0.45 })
    );
    shieldSphere.name = 'ShieldBubble';
    shieldSphere.position.y = 1.0;
    shieldSphere.visible = false;
    group.add(shieldSphere);

    // Golden Aura for Top Killer (👑 最多击杀者金光特效)
    const goldAura = new THREE.Group();
    goldAura.name = 'GoldAura';
    const goldRing = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.96, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd447, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    goldRing.rotation.x = -Math.PI / 2;
    goldRing.position.y = 0.04;
    const goldLight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.9, 2.2, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd447, transparent: true, opacity: 0.22, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    goldLight.position.y = 1.1;
    goldAura.add(goldRing, goldLight);
    goldAura.visible = false;
    group.add(goldAura);

    group.scale.setScalar(1.38);
    return group;
  }

  _initUI() {
    $('player-name-input').value = this.playerName;
    $('player-name-input').addEventListener('input', (e) => {
      this.playerName = (e.target.value || '').trim().slice(0, 12) || '大爆哥';
      localStorage.setItem('dabao_name', this.playerName);
      if (this.playType === 'online') {
        this._wsSend({ type: 'select_hero', hero: HEROES[this.selectedHeroIdx].id, name: this.playerName });
      }
    });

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

    // Platform Selection Modal & Switcher
    const setPlatform = (isMobile) => {
      this.touchEnabled = isMobile;
      $('platform-modal').classList.add('hidden');
      $('btn-switch-platform').textContent = isMobile ? '📱 手机版(点击切电脑)' : '💻 电脑版(点击切手机)';
    };
    $('btn-choose-mobile').addEventListener('click', () => setPlatform(true));
    $('btn-choose-pc').addEventListener('click', () => setPlatform(false));
    $('btn-switch-platform').addEventListener('click', () => setPlatform(!this.touchEnabled));
    $('btn-switch-platform').textContent = this.touchEnabled ? '📱 手机版(点击切电脑)' : '💻 电脑版(点击切手机)';

    // Room Code Create / Join (link stays unchanged!)
    $('room-input').value = this.roomId;
    $('btn-create-room').addEventListener('click', () => {
      const code = ($('room-input').value || '').trim().toUpperCase().slice(0, 10) || ('306' + Math.random().toString(36).slice(2, 4).toUpperCase());
      $('room-input').value = code;
      this.roomId = code;
      if (this.ws) { this.ws.close(); this.ws = null; }
      $('room-code-label').textContent = this.roomId;
      this._connectWS();
    });
    $('btn-join-room').addEventListener('click', () => {
      const code = ($('room-input').value || '').trim().toUpperCase().slice(0, 10);
      if (!code) { alert('请输入房间号！'); return; }
      this.roomId = code;
      if (this.ws) { this.ws.close(); this.ws = null; }
      $('room-code-label').textContent = this.roomId;
      this._connectWS();
    });

    $('btn-deploy').addEventListener('click', () => {
      if (this.playType === 'online') {
        this.startMatch(this.roomMatchActive);
      } else {
        this.startMatch(true);
      }
    });

    // Host powers in-game
    $('btn-ghost').addEventListener('click', () => this._toggleGhostMode());
    $('btn-timestop').addEventListener('click', () => this._toggleTimeStop());
    $('btn-announce').addEventListener('click', () => {
      const txt = prompt('输入全服通告内容：', '306全员集合中路对决！');
      if (txt) this._wsSend({ type: 'announce', text: txt });
    });
    $('btn-endround').addEventListener('click', () => {
      if (this.playType === 'online' && this.isHost) {
        if (!this.matchActive) {
          this._wsSend({ type: 'match_begin' });
        } else {
          this._triggerOnlineMatchOver();
        }
      }
    });

    document.querySelectorAll('.fmt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.fmt-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.format = btn.dataset.fmt;
        $('duel-role-row').classList.toggle('hidden', this.playType !== 'online');
        $('team-pick-row').classList.toggle('hidden', this.format !== 'team');
        if (this.playType === 'online' && this.ws && this.isHost) {
          this._wsSend({ type: 'set_mode', mode: this.modeId, format: this.format });
        }
      });
    });

    $('btn-role-fight').addEventListener('click', () => {
      this.myRole = 'fighter';
      this._wsSend({ type: 'select_hero', hero: HEROES[this.selectedHeroIdx].id, name: this.playerName, role: 'fighter' });
    });
    $('btn-role-spec').addEventListener('click', () => {
      this.myRole = 'spectator';
      this._wsSend({ type: 'select_hero', hero: HEROES[this.selectedHeroIdx].id, name: this.playerName, role: 'spectator' });
    });
    $('btn-team-red').addEventListener('click', () => {
      this.myTeam = 'red';
      $('btn-team-red').classList.add('active'); $('btn-team-blue').classList.remove('active');
      this._wsSend({ type: 'select_hero', hero: HEROES[this.selectedHeroIdx].id, name: this.playerName, team: 'red' });
    });
    $('btn-team-blue').addEventListener('click', () => {
      this.myTeam = 'blue';
      $('btn-team-blue').classList.add('active'); $('btn-team-red').classList.remove('active');
      this._wsSend({ type: 'select_hero', hero: HEROES[this.selectedHeroIdx].id, name: this.playerName, team: 'blue' });
    });

    $('btn-spec-prev').addEventListener('click', () => { this.specIndex -= 1; });
    $('btn-spec-next').addEventListener('click', () => { this.specIndex += 1; });
    $('btn-chat-send').addEventListener('click', () => {
      const txt = ($('chat-input').value || '').trim();
      if (!txt) return;
      $('chat-input').value = '';
      this._wsSend({ type: 'chat', text: txt });
    });
    $('btn-pickup-sniper').addEventListener('click', () => this._tryInteract());
    $('btn-lobby-pause-rot').addEventListener('click', () => {
      this.lobbyAutoRotate = !this.lobbyAutoRotate;
      const btn = $('btn-lobby-pause-rot');
      btn.textContent = this.lobbyAutoRotate ? '⏸ 暂停旋转' : '▶ 继续旋转';
      btn.classList.toggle('active', this.lobbyAutoRotate);
    });
    $('btn-lobby-zoom-in').addEventListener('click', () => {
      this.lobbyZoom = Math.min(2.4, this.lobbyZoom + 0.25);
    });
    $('btn-lobby-zoom-out').addEventListener('click', () => {
      this.lobbyZoom = Math.max(0.55, this.lobbyZoom - 0.25);
    });
    $('radar-box').addEventListener('click', (e) => {
      e.stopPropagation();
      this._toggleTacticalMap();
    });
    $('tactical-map-overlay').addEventListener('click', () => this._toggleTacticalMap(false));

    $('btn-free-cursor').addEventListener('click', () => {
      this.cursorUnlocked = !this.cursorUnlocked;
      $('btn-free-cursor').classList.toggle('active', this.cursorUnlocked);
      if (this.cursorUnlocked && document.pointerLockElement) document.exitPointerLock();
      else if (!this.cursorUnlocked && !this.touchEnabled) this._requestLock();
    });

    $('wpill-1').addEventListener('click', () => this._switchSlot(1));
    $('wpill-2').addEventListener('click', () => this._switchSlot(2));
    $('wpill-3').addEventListener('click', () => this._switchSlot(3));
    $('wpill-4').addEventListener('click', () => this._switchSlot(4));
    $('wpill-5').addEventListener('click', () => this._switchSlot(5));

    $('btn-hud-menu').addEventListener('click', () => {
      if (document.pointerLockElement) document.exitPointerLock();
      this.state = 'paused';
      $('host-pause-panel').classList.toggle('hidden', !(this.playType === 'online' && this.isHost));
      $('btn-pause-endround').textContent = this.matchActive ? '⏹ 结束本局' : '▶ 开始计分对局';
      $('pause-modal').classList.remove('hidden');
    });
    $('btn-pause-ghost').addEventListener('click', () => this._toggleGhostMode());
    $('btn-pause-timestop').addEventListener('click', () => this._toggleTimeStop());
    $('btn-pause-announce').addEventListener('click', () => $('btn-announce').click());
    $('btn-pause-endround').addEventListener('click', () => {
      $('btn-endround').click();
      $('pause-modal').classList.add('hidden');
      this.state = 'playing';
      if (!this.touchEnabled) this._requestLock();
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
        this.lobbyDragBtn = e.button;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      } else if (this.state === 'playing' && !this.touchEnabled && !this.isPointerLocked) {
        this.cursorUnlocked = false;
    this.mapExpanded = false;
    $('tactical-map-overlay').classList.add('hidden');
    $('btn-free-cursor').classList.remove('active');
        $('btn-free-cursor').classList.remove('active');
        this._requestLock();
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (this.state === 'lobby' && this.isDraggingLobby) {
        const dx = e.clientX - this.lastDragX;
        const dy = e.clientY - this.lastDragY;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        if (this.lobbyDragBtn === 2 || e.shiftKey) {
          this.lobbyPanX = THREE.MathUtils.clamp(this.lobbyPanX - dx * 0.008, -2.5, 2.5);
          this.lobbyPanY = THREE.MathUtils.clamp(this.lobbyPanY + dy * 0.008, -1.8, 2.2);
        } else {
          this.lobbyYaw += dx * 0.015;
          this.lobbyPitch = THREE.MathUtils.clamp(this.lobbyPitch + dy * 0.01, -0.18, 0.78);
        }
      }
    });
    window.addEventListener('pointerup', () => { this.isDraggingLobby = false; });

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.renderer.domElement;
      if (!this.isPointerLocked && this.state === 'playing' && !this.touchEnabled && !this.cursorUnlocked) {
        this.isAiming = false;
        this.mouseDown = false;
        this.state = 'paused';
        $('scope-overlay').classList.remove('active');
        $('host-pause-panel').classList.toggle('hidden', !(this.playType === 'online' && this.isHost));
        $('btn-pause-endround').textContent = this.matchActive ? '⏹ 结束本局' : '▶ 开始计分对局';
        $('pause-modal').classList.remove('hidden');
      } else if (this.isPointerLocked && this.state === 'paused') {
        this.state = 'playing';
        $('pause-modal').classList.add('hidden');
      }
    });

    document.addEventListener('mousemove', (e) => {
      // Allow looking around even when frozen/controlled; clamp spikes to prevent sky-snapping!
      if (this.state !== 'playing' || !this.isPointerLocked || !this.player) return;
      if (Math.abs(e.movementX) > 180 || Math.abs(e.movementY) > 180) return;
      const dx = Math.max(-65, Math.min(65, e.movementX));
      const dy = Math.max(-65, Math.min(65, e.movementY));
      const sens = this.isAiming ? 0.0015 : 0.0021;
      this.player.yaw -= dx * sens;
      this.player.pitch -= dy * sens;
      this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch));
    });

    window.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing' || this.touchEnabled || !this.isPointerLocked) return;
      if (this.viewMode === 2) return; // 2nd person: disallow attack & aim
      if (e.button === 0) {
        this.mouseDown = true;
        this._handlePrimaryAttack(true);
      }
      if (e.button === 2) {
        if (this.player && (this.player.vehicle || this.player.slot === 1 || this.player.slot === 4 || this.player.slot === 5)) {
          this.rightDownAt = performance.now();
          if (!this.isAiming) {
            this.isAiming = true;
            this._aimWasOff = true;
          } else {
            this._aimWasOff = false;
          }
        }
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2 && !this.touchEnabled) {
        const heldMs = performance.now() - this.rightDownAt;
        if (heldMs > 220) {
          this.isAiming = false; // Long press: release cancels aim!
        } else if (!this._aimWasOff) {
          this.isAiming = false; // Quick tap while aiming: toggles off!
        }
      }
    });
    window.addEventListener('contextmenu', (e) => {
      if (this.state !== 'lobby') e.preventDefault();
    });

    window.addEventListener('wheel', (e) => {
      if (this.state === 'lobby') {
        if (e.target === this.renderer.domElement) {
          this.lobbyZoom = THREE.MathUtils.clamp(this.lobbyZoom - Math.sign(e.deltaY) * 0.14, 0.55, 2.4);
        }
        return;
      }
      if (this.state !== 'playing' || !this.player || this.modeId === 'sword_only') return;
      if (this.player.vehicle) {
        this.player.vehicleWeapon = this.player.vehicleWeapon === 'cannon' ? 'mg' : 'cannon';
        return;
      }
      const next = ((this.player.slot - 1 + (e.deltaY > 0 ? 1 : 2)) % 3) + 1;
      this._switchSlot(next);
    });

    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (this.state !== 'playing') return;
      if (e.code === 'Tab' || e.code === 'AltLeft' || e.code === 'AltRight') {
        e.preventDefault();
        this.cursorUnlocked = !this.cursorUnlocked;
        $('btn-free-cursor').classList.toggle('active', this.cursorUnlocked);
        if (this.cursorUnlocked && document.pointerLockElement) document.exitPointerLock();
        else if (!this.cursorUnlocked && !this.touchEnabled) this._requestLock();
        return;
      }
      if (e.code === 'KeyT') {
        e.preventDefault();
        this._toggleTacticalMap();
        return;
      }
      if (this.myRole === 'spectator' && !e.target?.matches?.('input, textarea')) {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') { this.specIndex -= 1; return; }
        if (e.code === 'ArrowRight' || e.code === 'KeyD') { this.specIndex += 1; return; }
      }
      if (this.playType === 'online' && this.isHost) {
        if (e.code === 'F1') { e.preventDefault(); this._toggleGhostMode(); }
        if (e.code === 'F2') { e.preventDefault(); this._toggleTimeStop(); }
        if (e.code === 'F3') { e.preventDefault(); $('btn-announce').click(); }
        if (e.code === 'F4') { e.preventDefault(); $('btn-endround').click(); }
      }
      if (e.code === 'KeyV' && !this.touchEnabled && !e.repeat) {
        this._toggleView();
      }
      if (this._isPlayerFrozen() || this.ceremonyActive || this.myRole === 'spectator' || this.player?.respawnTimer > 0) return;
      const kb = this.keybinds;
      if (e.code === kb.jump) this._tryJump();
      if (e.code === kb.dash) this._tryDash();
      if (e.code === kb.skill) this._tryHeroSkill();
      if (e.code === 'KeyB') this._tryFly();
      if (e.code === kb.prone) this._toggleProne();
      if (e.code === kb.reload) this._startReload();
      if (e.code === (kb.interact || 'KeyE')) this._tryInteract();
      if (e.code === kb.swap && this.modeId !== 'sword_only') this._cycleSlot();
      if (e.code === 'KeyG' && this.modeId !== 'sword_only' && this.viewMode !== 2) this._throwGrenade();
      if (e.code === 'Digit1') { if (this.player?.vehicle) this.player.vehicleWeapon = 'cannon'; else this._switchSlot(1); }
      if (e.code === 'Digit2') { if (this.player?.vehicle) this.player.vehicleWeapon = 'mg'; else this._switchSlot(2); }
      if (e.code === 'Digit3') this._switchSlot(3);
      if (e.code === 'Digit4' && this.player?.hasSniper) this._switchSlot(4);
      if (e.code === 'Digit5' && this.player?.specialWeapon) this._switchSlot(5);
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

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
      // Allow looking around even when frozen/controlled!
      if (!this.player || this.editingLayout) return;
      for (const t of e.changedTouches) {
        if (t.identifier !== aimTouchId) continue;
        const dx = t.clientX - lastAim.x;
        const dy = t.clientY - lastAim.y;
        lastAim = { x: t.clientX, y: t.clientY };
        const sens = this.isAiming ? 0.0068 : 0.0088;
        this.player.yaw -= dx * sens;
        this.player.pitch -= dy * (sens * 0.85);
        this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch));
      }
    }, { passive: false });

    $('tbtn-aim').addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.player && (this.player.slot === 1 || this.player.slot === 4)) {
        this.isAiming = !this.isAiming;
        $('tbtn-aim').classList.toggle('active', this.isAiming);
      }
    });
    $('tbtn-tps').addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.editingLayout) return;
      this._toggleView();
    });

    $('tbtn-prone').addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (!this._isPlayerFrozen()) this._toggleProne();
    });
    $('tbtn-swap').addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.player || this.modeId === 'sword_only') return;
      this._cycleSlot();
    });
    $('tbtn-jump').addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.player?.ghostMode) { this.keys['Space'] = true; return; }
      if (!this._isPlayerFrozen()) this._tryJump();
    });
    $('tbtn-jump').addEventListener('touchend', () => { this.keys['Space'] = false; });
    $('tbtn-descend').addEventListener('touchstart', (e) => { e.preventDefault(); this.keys['KeyC'] = true; });
    $('tbtn-descend').addEventListener('touchend', () => { this.keys['KeyC'] = false; });
    $('tbtn-dash').addEventListener('touchstart', (e) => { e.preventDefault(); if (!this._isPlayerFrozen()) this._tryDash(); });
    $('tbtn-skill').addEventListener('touchstart', (e) => { e.preventDefault(); if (!this._isPlayerFrozen()) this._tryHeroSkill(); });
    $('tbtn-fly').addEventListener('touchstart', (e) => { e.preventDefault(); if (!this._isPlayerFrozen()) this._tryFly(); });

    const tThrow = $('tbtn-throw');
    let throwTouchId = null;
    let lastThrow = { x: 0, y: 0 };
    tThrow.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      throwTouchId = t.identifier;
      lastThrow = { x: t.clientX, y: t.clientY };
      this.mouseDown = true;
      if (!this._isPlayerFrozen()) this._handlePrimaryAttack(true);
    }, { passive: false });
    tThrow.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (!this.player || this.editingLayout) return;
      for (const t of e.changedTouches) {
        if (t.identifier !== throwTouchId) continue;
        const dx = t.clientX - lastThrow.x;
        const dy = t.clientY - lastThrow.y;
        lastThrow = { x: t.clientX, y: t.clientY };
        const sens = this.isAiming ? 0.0068 : 0.0088;
        this.player.yaw -= dx * sens;
        this.player.pitch -= dy * (sens * 0.85);
        this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch));
      }
    }, { passive: false });
    const stopThrow = () => { throwTouchId = null; this.mouseDown = false; };
    tThrow.addEventListener('touchend', stopThrow);
    tThrow.addEventListener('touchcancel', stopThrow);
  }

  _initLayoutEditor() {
    const ids = [
      'joy-zone', 'tbtn-tps', 'tbtn-descend', 'tbtn-aim', 'tbtn-jump', 'tbtn-skill', 'tbtn-fly', 'tbtn-swap', 'tbtn-dash', 'tbtn-throw', 'tbtn-prone',
      'hud-top-left-stack', 'scoreboard-bar', 'hud-top-right',
    ];
    let selectedEl = null;

    const getEl = (id) => document.getElementById(id) || document.querySelector('.' + id);

    const applySaved = () => {
      try {
        const saved = JSON.parse(localStorage.getItem('dabao_touch_layout') || '{}');
        for (const id of ids) {
          const el = getEl(id);
          const cfg = saved[id];
          if (el && cfg) {
            if (cfg.left !== undefined) { el.style.position = 'fixed'; el.style.left = cfg.left + 'px'; el.style.top = cfg.top + 'px'; el.style.right = 'auto'; el.style.bottom = 'auto'; }
            if (cfg.scale !== undefined) el.style.transform = `scale(${cfg.scale})`;
          }
        }
      } catch (_) {}
    };
    applySaved();

    const saveAll = () => {
      const data = {};
      for (const id of ids) {
        const el = getEl(id);
        if (!el) continue;
        const m = (el.style.transform || '').match(/scale\(([^)]+)\)/);
        const scale = m ? parseFloat(m[1]) : 1;
        data[id] = el.style.left ? { left: parseFloat(el.style.left), top: parseFloat(el.style.top), scale } : { scale };
      }
      localStorage.setItem('dabao_touch_layout', JSON.stringify(data));
    };

    $('btn-customize-layout').addEventListener('click', () => {
      $('pause-modal').classList.add('hidden');
      this.state = 'playing';
      this.editingLayout = true;
      $('touch-controls').classList.remove('hidden');
      $('game-hud').classList.add('editing-layout');
      $('layout-editor-bar').classList.remove('hidden');
    });

    $('btn-layout-save').addEventListener('click', () => {
      saveAll();
      this.editingLayout = false;
      $('game-hud').classList.remove('editing-layout');
      $('layout-editor-bar').classList.add('hidden');
      $('touch-controls').classList.toggle('hidden', !this.touchEnabled);
      for (const id of ids) getEl(id)?.classList.remove('selected-ctrl');
    });

    $('btn-layout-reset').addEventListener('click', () => {
      localStorage.removeItem('dabao_touch_layout');
      for (const id of ids) {
        const el = getEl(id);
        if (el) { el.style.cssText = ''; el.classList.remove('selected-ctrl'); }
      }
    });

    $('layout-size-slider').addEventListener('input', (e) => {
      if (selectedEl) selectedEl.style.transform = `scale(${e.target.value})`;
    });

    for (const id of ids) {
      const el = getEl(id);
      if (!el) continue;
      let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
      el.addEventListener('pointerdown', (e) => {
        if (!this.editingLayout) return;
        e.stopPropagation();
        dragging = true;
        if (selectedEl) selectedEl.classList.remove('selected-ctrl');
        selectedEl = el;
        el.classList.add('selected-ctrl');
        const m = (el.style.transform || '').match(/scale\(([^)]+)\)/);
        $('layout-size-slider').value = m ? m[1] : '1';
        const r = el.getBoundingClientRect();
        el.style.position = 'fixed';
        el.style.left = r.left + 'px';
        el.style.top = r.top + 'px';
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      });
      window.addEventListener('pointermove', (e) => {
        if (!dragging || !this.editingLayout) return;
        el.style.left = Math.max(0, Math.min(window.innerWidth - 50, ox + e.clientX - sx)) + 'px';
        el.style.top = Math.max(0, Math.min(window.innerHeight - 50, oy + e.clientY - sy)) + 'px';
      });
      window.addEventListener('pointerup', () => { dragging = false; });
    }
  }

  _initKeybindEditor() {
    const labels = {
      forward: '向前移动', backward: '向后移动', left: '向左移动', right: '向右移动',
      jump: '跳跃/二段跳', dash: '冲刺技能', skill: '英雄技能', swap: '切换武器', reload: '手动换弹', interact: '拾取/驾驶载具', prone: '趴下动作',
    };
    let listeningKey = null;

    const renderList = () => {
      const wrap = $('keybind-list');
      wrap.innerHTML = '';
      for (const [action, label] of Object.entries(labels)) {
        const row = document.createElement('div');
        row.className = 'kb-row';
        row.innerHTML = `<span>${label}</span><button class="kb-btn">${this.keybinds[action]}</button>`;
        const btn = row.querySelector('.kb-btn');
        btn.addEventListener('click', () => {
          document.querySelectorAll('.kb-btn').forEach((b) => b.classList.remove('listening'));
          btn.classList.add('listening');
          btn.textContent = '请按键...';
          listeningKey = action;
        });
        wrap.appendChild(row);
      }
    };

    window.addEventListener('keydown', (e) => {
      if (!listeningKey) return;
      e.preventDefault();
      e.stopPropagation();
      this.keybinds[listeningKey] = e.code;
      localStorage.setItem('dabao_pc_keys_v2', JSON.stringify(this.keybinds));
      listeningKey = null;
      renderList();
    }, true);

    $('btn-customize-keys').addEventListener('click', () => {
      $('pause-modal').classList.add('hidden');
      renderList();
      $('keybind-modal').classList.remove('hidden');
    });
    $('btn-kb-reset').addEventListener('click', () => {
      localStorage.removeItem('dabao_pc_keys_v2');
      this.keybinds = this._loadKeybinds();
      renderList();
    });
    $('btn-kb-close').addEventListener('click', () => {
      $('keybind-modal').classList.add('hidden');
      $('pause-modal').classList.remove('hidden');
    });
  }

  _setPlayType(ptype) {
    this.playType = ptype;
    document.querySelectorAll('.playtype-btn').forEach((b) => b.classList.toggle('active', b.dataset.ptype === ptype));
    $('ai-panel').classList.toggle('hidden', ptype !== 'ai');
    $('online-panel').classList.toggle('hidden', ptype !== 'online');

    if (ptype === 'online') {
      $('room-code-label').textContent = this.ws ? this.roomId : '未加入';
      $('btn-deploy-text').textContent = '进入场地 (等待房主开局)';
    } else {
      $('btn-deploy-text').textContent = '立即开战 (开始 1V1)';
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
        this._wsSend({ type: 'select_hero', hero: HEROES[this.selectedHeroIdx].id, name: this.playerName });
      } else if (msg.type === 'kicked') {
        alert('你已被房主移出房间');
        this.ws.close();
        this.ws = null;
        this.returnToLobby();
        this._setPlayType('ai');
      } else if (msg.type === 'room_state') {
        this.isHost = msg.hostId === this.myPid;
        this.roomMatchActive = !!msg.matchActive;
        this.modeId = msg.mode;
        this.format = msg.format || 'ffa';
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === this.modeId));
        document.querySelectorAll('.fmt-btn').forEach((b) => b.classList.toggle('active', b.dataset.fmt === this.format));
        $('duel-role-row').classList.toggle('hidden', this.playType !== 'online');
        $('team-pick-row').classList.toggle('hidden', this.format !== 'team');
        this._updateModeUI();
        $('room-count').textContent = msg.players.length;
        $('room-status-hint').textContent = this.isHost ? '你是房主：可先进场地，点右上角「▶开局」正式计分！' : '选好角色后点下方即可进入场地热身，等房主开局！';
        $('btn-deploy').disabled = false;

        const me = msg.players.find((x) => x.id === this.myPid);
        if (me) {
          this.myRole = me.role || 'fighter';
          this.myTeam = me.team || 'red';
          $('btn-role-fight').classList.toggle('active', this.myRole === 'fighter');
          $('btn-role-spec').classList.toggle('active', this.myRole === 'spectator');
        }

        const listEl = $('room-players');
        listEl.innerHTML = '';
        for (const pl of msg.players) {
          const h = HEROES.find((x) => x.id === pl.hero) || HEROES[0];
          const div = document.createElement('div');
          div.className = 'rp-item';
          const tag = this.format === 'duel' ? (pl.role === 'spectator' ? '[观战]' : '[单挑]') : this.format === 'team' ? (pl.team === 'blue' ? '[蓝]' : '[红]') : '';
          const kickBtn = (this.isHost && !pl.isHost) ? `<button class="btn-kick" data-pid="${pl.id}">踢出</button>` : '';
          div.innerHTML = `<div class="rp-left"><img src="${h.portrait}" /><span>${tag}${pl.name}${pl.isHost ? '👑' : ''}</span></div>${kickBtn}`;
          if (kickBtn) {
            div.querySelector('.btn-kick').addEventListener('click', () => this._wsSend({ type: 'kick', targetId: pl.id }));
          }
          listEl.appendChild(div);
        }
        this._syncRemoteRoster(msg.players);
      } else if (msg.type === 'chat') {
        const cm = $('chat-messages');
        if (cm) {
          const line = document.createElement('div');
          line.className = 'chat-line';
          line.textContent = `${msg.fromName}: ${msg.text}`;
          cm.appendChild(line);
          while (cm.children.length > 20) cm.firstChild.remove();
          cm.scrollTop = cm.scrollHeight;
        }
      } else if (msg.type === 'team_round_win') {
        this.teamWins = msg.teamWins || this.teamWins;
        this._announce(`${msg.winner === 'red' ? '🔴 红队' : '🔵 蓝队'} 赢得本局！`, `比分 红 ${this.teamWins.red} : ${this.teamWins.blue} 蓝`, msg.winner === 'red' ? '#ff2e88' : '#2de2ff');
        if (this.state === 'playing' && this.player) {
          this._resetForNextTeamRound();
        }
      } else if (msg.type === 'match_start') {
        this.modeId = msg.mode;
        this.format = msg.format || this.format;
        this.startMatch(true);
      } else if (msg.type === 'match_begin') {
        this.modeId = msg.mode;
        this.format = msg.format || this.format;
        if (this.state === 'playing' && this.player) {
          this._beginOfficialRound();
        } else {
          this.startMatch(true);
        }
      } else if (msg.type === 'time_stop') {
        this.timeStopped = !!msg.active;
        this.timeStopHostId = msg.hostId;
        $('timestop-banner').classList.toggle('hidden', !this.timeStopped);
        if ($('btn-timestop')) $('btn-timestop').textContent = this.timeStopped ? '▶ 解停' : '⏸ 时停';
      } else if (msg.type === 'local_timestop') {
        if (this.player && this.player.pos.distanceTo(new THREE.Vector3(msg.x, msg.y, msg.z)) <= 11) {
          this.localFreezeTimer = 5.0;
          this._announce('局部时停！', '你被 FROST-01 冻结 5 秒！', '#2de2ff');
        }
      } else if (msg.type === 'decoy_spawn') {
        const dGroup = this.heroModels[msg.hero]?.clone() || new THREE.Group();
        dGroup.position.set(msg.x, msg.y, msg.z);
        dGroup.rotation.y = msg.yaw + Math.PI;
        this.scene.add(dGroup);
        this.decoys.push({ id: msg.decoyId, group: dGroup, life: 10.0 });
      } else if (msg.type === 'decoy_break') {
        this._removeDecoy(msg.decoyId);
      } else if (msg.type === 'announce') {
        const b = $('global-announce-banner');
        b.textContent = `📢 ${msg.fromName ? msg.fromName + ': ' : ''}${msg.text}`;
        b.classList.remove('hidden');
        clearTimeout(this._gAnnTimer);
        this._gAnnTimer = setTimeout(() => b.classList.add('hidden'), 4000);
      } else if (msg.type === 'match_over') {
        this._triggerVictoryCeremony(msg.rankings || []);
      } else if (msg.type === 'state') {
        const rp = this.remotePlayers.get(msg.from);
        if (rp) {
          if (!rp.inMatch) { rp.inMatch = true; this.scene.add(rp.group); }
          const dx = msg.x - rp.group.position.x, dz = msg.z - rp.group.position.z;
          rp._lastMoveSpeed = Math.min(14, Math.hypot(dx, dz) * 18);
          rp._moveDecay = 0.14;
          rp.group.position.set(msg.x, msg.y, msg.z);
          rp.group.rotation.y = (msg.bodyYaw ?? msg.yaw) + Math.PI;
          const wasDead = !!rp.dead;
          rp.dead = !!msg.dead;
          rp.isProne = !!msg.prone;
          if (rp.dead && !wasDead) {
            this._spawnDeathBurst(rp.group.position, this.format === 'team' ? (rp.team === 'blue' ? 0x2de2ff : 0xff2e88) : rp.hero.colorInt);
          }
          rp.group.rotation.x = rp.isProne && !rp.dead ? -1.35 : 0;
          rp.group.scale.setScalar(rp.isProne && !rp.dead ? 0.72 : 1.0);
          rp.group.visible = !msg.invis && !rp.dead;
          const sb = rp.group.getObjectByName('ShieldBubble');
          if (sb) sb.visible = !!msg.shielded;
          const ha = rp.group.getObjectByName('HealAura');
          if (ha) ha.visible = !!msg.healing;
          this._updateHandWeapon(rp.group, msg.slot || 1, msg.sw || '');
          if (typeof msg.hp === 'number' && !rp.dead) {
            const diff = Math.round(msg.hp - rp.hp);
            if (diff < 0) {
              rp.hitFlashTimer = 0.25;
              this._setHitFlash(rp.group, true);
              rp.hpDelta = diff;
              rp.hpDeltaTimer = 1.4;
            } else if (diff > 0) {
              rp.hpDelta = diff;
              rp.hpDeltaTimer = 1.4;
            }
          }
          rp.hp = msg.hp;
          rp.kills = msg.kills ?? rp.kills;
          rp.deaths = msg.deaths ?? rp.deaths;
        }
      } else if (msg.type === 'throw_nade') {
        this._spawnGrenade(new THREE.Vector3(msg.x, msg.y, msg.z), new THREE.Vector3(msg.vx, msg.vy, msg.vz), msg.from, msg.color || 0x8aa856);
      } else if (msg.type === 'sword_slash') {
        this.effects.addSwordSlashArc(new THREE.Vector3(msg.x, msg.y + 1.0, msg.z), msg.yaw || 0, !!msg.isVertical, msg.color || 0x2de2ff);
      } else if (msg.type === 'damage' && msg.target === this.myPid) {
        this._damagePlayer(msg.amount, msg.from);
      } else if (msg.type === 'kill') {
        if (this.matchActive) {
          const killerRp = this.remotePlayers.get(msg.killer);
          const victimRp = this.remotePlayers.get(msg.victim);
          if (killerRp && msg.killer !== this.myPid) killerRp.kills++;
          if (victimRp && msg.victim !== this.myPid) victimRp.deaths++;
          const kName = msg.killer === this.myPid ? this.playerName : (killerRp?.name || '玩家');
          const vName = msg.victim === this.myPid ? this.playerName : (victimRp?.name || '玩家');
          this._addKillFeed(kName, vName);
          const killerHeroId = msg.heroId || (msg.killer === this.myPid ? this.player?.hero?.id : killerRp?.hero?.id);
          if (killerHeroId) this.audio.playHeroKillLine(killerHeroId, msg.voiceIdx);
          if (msg.killer === this.myPid && this.player) {
            this.player.kills++;
            this.audio.playKill();
            if (this.format === 'team') {
              let teamK = this.myRole !== 'spectator' ? this.player.kills : 0;
              for (const rp of this.remotePlayers.values()) {
                if (rp.team === this.myTeam) teamK += rp.kills;
              }
              if (teamK >= 8) {
                this.teamWins[this.myTeam]++;
                if (this.teamWins[this.myTeam] >= 3) {
                  this._triggerOnlineMatchOver();
                } else {
                  this._wsSend({ type: 'team_round_win', winner: this.myTeam, teamWins: this.teamWins });
                  this._announce(`${this.myTeam === 'red' ? '🔴 红队' : '🔵 蓝队'} 赢得本局！`, `比分 红 ${this.teamWins.red} : ${this.teamWins.blue} 蓝`, this.myTeam === 'red' ? '#ff2e88' : '#2de2ff');
                  this._resetForNextTeamRound();
                }
              }
            } else if (this.player.kills >= 10) {
              this._triggerOnlineMatchOver();
            }
          }
        }
      } else if (msg.type === 'leave_match') {
        const rp = this.remotePlayers.get(msg.from);
        if (rp) { rp.inMatch = false; this.scene.remove(rp.group); }
      } else if (msg.type === 'player_left') {
        const rp = this.remotePlayers.get(msg.playerId);
        if (rp) { this.scene.remove(rp.group); this.remotePlayers.delete(msg.playerId); }
      }
    };
  }

  _wsSend(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }

  _animateCharacterMove(group, speed, dt, isProne = false, isDead = false) {
    if (!group) return;
    if (!group.userData._animInit) {
      group.userData._animInit = true;
      group.userData.walkPhase = 0;
      const bones = {};
      group.traverse((o) => {
        if (o.isBone && o.name) {
          if (o.name === '右腕' || o.name === '左腕' || o.name === '右足' || o.name === '左足') {
            bones[o.name] = o;
          }
        }
      });
      group.userData.bones = bones;
      group.userData.legL = group.getObjectByName('LegL');
      group.userData.legR = group.getObjectByName('LegR');
      group.userData.hand = group.getObjectByName('HandWeapon');
    }
    const { bones, legL, legR, hand } = group.userData;
    const moving = speed > 0.35 && !isProne && !isDead;
    if (moving) {
      group.userData.walkPhase += dt * (4.5 + Math.min(12, speed) * 0.65);
    }
    const sw = moving ? Math.sin(group.userData.walkPhase) * 0.65 : 0;
    const lerpK = Math.min(1, 14 * dt);

    if (bones['右足']) bones['右足'].rotation.x = THREE.MathUtils.lerp(bones['右足'].rotation.x, sw, lerpK);
    if (bones['左足']) bones['左足'].rotation.x = THREE.MathUtils.lerp(bones['左足'].rotation.x, -sw, lerpK);
    if (bones['右腕']) {
      bones['右腕'].rotation.x = THREE.MathUtils.lerp(bones['右腕'].rotation.x, -sw * 0.85, lerpK);
      bones['右腕'].rotation.z = THREE.MathUtils.lerp(bones['右腕'].rotation.z, 0.42, lerpK);
    }
    if (bones['左腕']) {
      bones['左腕'].rotation.x = THREE.MathUtils.lerp(bones['左腕'].rotation.x, sw * 0.85, lerpK);
      bones['左腕'].rotation.z = THREE.MathUtils.lerp(bones['左腕'].rotation.z, -0.42, lerpK);
    }
    if (legL) legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, -sw, lerpK);
    if (legR) legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, sw, lerpK);
    if (hand) {
      hand.rotation.x = THREE.MathUtils.lerp(hand.rotation.x, -sw * 0.45, lerpK);
      hand.position.y = THREE.MathUtils.lerp(hand.position.y, 1.32 + (moving ? Math.abs(Math.cos(group.userData.walkPhase)) * 0.08 : 0), lerpK);
    }
  }

  _cloneHeroModel(heroId, team = null) {
    const src = this.heroModels[heroId];
    const group = SkeletonUtils.clone(src);
    const cloneMat = (m) => {
      const c = m.clone();
      if (c.uniforms) {
        c.uniforms = THREE.UniformsUtils.clone(c.uniforms);
        if (c.uniforms.diffuse?.value) c.userData = { ...c.userData, origDiffuse: c.uniforms.diffuse.value.clone() };
        if (c.uniforms.emissive?.value) c.userData = { ...c.userData, origEmissiveU: c.uniforms.emissive.value.clone() };
      }
      if (c.color) c.userData = { ...c.userData, origColor: c.color.getHex() };
      if (c.emissive) c.userData = { ...c.userData, origEmissive: c.emissive.getHex() };
      return c;
    };
    group.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material = Array.isArray(o.material) ? o.material.map(cloneMat) : cloneMat(o.material);
      }
    });
    if (this.format === 'team' && (team === 'red' || team === 'blue')) {
      const tCol = team === 'blue' ? 0x2de2ff : 0xff2e88;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.62, 0.08, 8, 24),
        new THREE.MeshBasicMaterial({ color: tCol })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.08;
      ring.name = 'TeamRing';
      group.add(ring);
      const badge = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 10, 8),
        new THREE.MeshBasicMaterial({ color: tCol })
      );
      badge.position.set(0, 2.25, 0);
      group.add(badge);
    }
    const healAura = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.78, 1.95, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x2eff9c, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    healAura.position.y = 1.0;
    healAura.name = 'HealAura';
    healAura.visible = false;
    group.add(healAura);
    return group;
  }

  _setHitFlash(group, active) {
    if (!group) return;
    const applyMat = (m) => {
      if (!m) return;
      if (m.uniforms) {
        if (m.uniforms.diffuse?.value) {
          if (active) m.uniforms.diffuse.value.setRGB(1, 0.15, 0.15);
          else if (m.userData?.origDiffuse) m.uniforms.diffuse.value.copy(m.userData.origDiffuse);
        }
        if (m.uniforms.emissive?.value) {
          if (active) m.uniforms.emissive.value.setRGB(0.8, 0.05, 0.05);
          else if (m.userData?.origEmissiveU) m.uniforms.emissive.value.copy(m.userData.origEmissiveU);
        }
      }
      if (m.color) m.color.setHex(active ? 0xff2222 : (m.userData?.origColor ?? 0xffffff));
      if (m.emissive) m.emissive.setHex(active ? 0xff1111 : (m.userData?.origEmissive ?? 0x000000));
    };
    group.traverse((o) => {
      if (o.isMesh && o.material && o.name !== 'ShieldBubble' && o.name !== 'TeamRing' && o.name !== 'GoldAura' && o.name !== 'HealAura') {
        if (Array.isArray(o.material)) o.material.forEach(applyMat);
        else applyMat(o.material);
      }
    });
  }

  _spawnDeathBurst(pos, colorInt = 0xff2e55) {
    const c = pos.clone().add(new THREE.Vector3(0, 1.0, 0));
    this.effects.spawnBurst(c, colorInt, 28, 12);
    this.effects.spawnBurst(c, 0xffffff, 14, 9);
    this.effects.addShockwave(pos, colorInt, 4.5, 0.38);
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
      const teamColorHex = this.format === 'team' ? (pl.team === 'blue' ? '#2de2ff' : '#ff2e88') : h.colorHex;
      if (!existing) {
        const group = this._cloneHeroModel(h.id, pl.team);
        group.add(this._makeNameSprite(pl.name, teamColorHex));
        if (this.state === 'playing' && pl.role !== 'spectator') this.scene.add(group);
        this.remotePlayers.set(pl.id, {
          id: pl.id, hero: h, name: pl.name, role: pl.role || 'fighter', team: pl.team || 'red', group,
          hp: GAME_MODES[this.modeId].maxHp, kills: 0, deaths: 0, hitFlashTimer: 0,
          inMatch: this.state === 'playing' && pl.role !== 'spectator',
        });
      } else {
        const teamChanged = existing.team !== (pl.team || 'red');
        existing.role = pl.role || 'fighter';
        existing.team = pl.team || 'red';
        if (existing.hero.id !== h.id || existing.name !== pl.name || teamChanged) {
          const prevPos = existing.group.position.clone();
          const prevRot = existing.group.rotation.y;
          this.scene.remove(existing.group);
          const newGroup = this._cloneHeroModel(h.id, existing.team);
          newGroup.add(this._makeNameSprite(pl.name, teamColorHex));
          newGroup.position.copy(prevPos);
          newGroup.rotation.y = prevRot;
          existing.hero = h;
          existing.name = pl.name;
          existing.group = newGroup;
          if (existing.inMatch && this.state === 'playing' && existing.role !== 'spectator') this.scene.add(newGroup);
        }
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
    $('skill-dash-name').textContent = `${h.dash.name} (5s)`;
    $('skill-dash-desc').textContent = h.dash.desc;
    $('skill-e-name').textContent = `${h.skill.name} (30s)`;
    $('skill-e-desc').textContent = h.skill.desc;

    if (this.lobbyHeroMesh) this.lobbyStage.remove(this.lobbyHeroMesh);
    this.lobbyHeroMesh = SkeletonUtils.clone(this.heroModels[h.id]);
    this.lobbyHeroMesh.scale.setScalar(h.pmxPath ? 1.15 : 1.45);
    this.lobbyStage.add(this.lobbyHeroMesh);
    if (this.lobbyRing) this.lobbyRing.material.color.setHex(h.colorInt);

    if (this.playType === 'online') {
      this._wsSend({ type: 'select_hero', hero: h.id, name: this.playerName });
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

  _isPlayerFrozen() {
    if (this.localFreezeTimer > 0) return true;
    if (this.timeStopped && !(this.playType === 'online' && this.isHost)) return true;
    return false;
  }

  _toggleTimeStop() {
    if (this.playType !== 'online' || !this.isHost) return;
    this._wsSend({ type: 'time_stop', active: !this.timeStopped });
  }

  _toggleGhostMode() {
    if (!this.player || !(this.playType === 'online' && this.isHost)) return;
    this.player.ghostMode = !this.player.ghostMode;
    $('btn-ghost').classList.toggle('active', this.player.ghostMode);
    if ($('tbtn-descend')) $('tbtn-descend').classList.toggle('hidden', !this.player.ghostMode);
    this._announce(this.player.ghostMode ? '👻 幽灵模式已开启' : '幽灵模式已关闭', 'Space上升 · C/⬇下降 · 穿墙免伤', '#2de2ff');
  }

  _getMySpawnPoint() {
    if (this.format === 'team' && this.playType === 'online') {
      // Same team spawns together, opposite team spawns opposite!
      return this.myTeam === 'blue' ? this.arena.spawnPoints[2].clone() : this.arena.spawnPoints[0].clone();
    }
    const spawnIdx = this.playType === 'online' && this.myPid ? (this.myPid - 1) % 4 : 0;
    return this.arena.spawnPoints[spawnIdx].clone();
  }

  _resetForNextTeamRound() {
    const mode = GAME_MODES[this.modeId];
    const p = this.player;
    p.pos.copy(this._getMySpawnPoint());
    p.hp = mode.maxHp;
    p.ammo = p.magSize;
    p.grenades = mode.startGrenades;
    p.invulnTimer = 3.0;
    p.kills = 0;
    p.deaths = 0;
    p.respawnTimer = 0;
    p.reloading = false;
    p.reloadTimer = 0;
    p.fireCd = 0;
    p.hasSniper = false;
    p.sniperAmmo = 0;
    $('reload-ring').classList.add('hidden');
    $('wpill-4').classList.add('hidden');
    this._switchSlot(1);
    for (const sn of this.arena.snipers) { sn.active = false; sn.mesh.visible = false; }
    this.arena.refreshSnipers();
    for (const rp of this.remotePlayers.values()) { rp.kills = 0; rp.deaths = 0; rp.hp = mode.maxHp; }
  }

  _beginOfficialRound() {
    const mode = GAME_MODES[this.modeId];
    this.matchActive = true;
    this.teamWins = { red: 0, blue: 0 };
    this._resetForNextTeamRound();
    $('warmup-banner').classList.add('hidden');
    $('btn-endround').textContent = '⏹';
    $('btn-endround').classList.remove('start-ready');
    this._announce('正式开局！', this.format === 'team' ? '团队对抗五局三胜 · 每局先8杀胜！' : '开始计分 · 率先 10 杀获胜！', '#2eff9c');
  }

  startMatch(activeNow = true) {
    this.audio.ensure();
    if ($('chk-bgm').checked) this.audio.startBGM();

    this.state = 'playing';
    this.matchActive = this.playType === 'ai' ? true : activeNow;
    this.ceremonyActive = false;
    this.timeStopped = false;
    this.localFreezeTimer = 0;
    this.isAiming = false;
    this.cursorUnlocked = false;
    this.mapExpanded = false;
    $('tactical-map-overlay').classList.add('hidden');
    $('btn-free-cursor').classList.remove('active');
    this.mapExpanded = false;
    this.viewMode = 0;
    this.teamWins = { red: 0, blue: 0 };
    $('vehicle-hud')?.classList.add('hidden');
    $('scope-overlay').classList.remove('active');
    $('timestop-banner').classList.add('hidden');
    $('warmup-banner').classList.toggle('hidden', this.matchActive || this.myRole === 'spectator');
    this.lobbyStage.visible = false;
    $('lobby-ui').classList.add('hidden');
    $('gameover-modal').classList.add('hidden');
    $('pause-modal').classList.add('hidden');
    $('game-hud').classList.remove('hidden');

    const isSpectator = this.playType === 'online' && this.myRole === 'spectator';
    $('touch-controls').classList.toggle('hidden', !this.touchEnabled || isSpectator);
    $('spectator-bar').classList.toggle('hidden', !isSpectator);
    $('spectator-chat').classList.toggle('hidden', !isSpectator);

    const isOnline = this.playType === 'online';
    const isOnlineHost = isOnline && this.isHost;
    $('btn-free-cursor').classList.toggle('hidden', this.touchEnabled);
    $('btn-ghost').classList.toggle('hidden', !isOnlineHost);
    $('btn-timestop').classList.toggle('hidden', !isOnlineHost);
    $('btn-announce').classList.toggle('hidden', !isOnline);
    $('btn-endround').classList.toggle('hidden', !isOnlineHost);
    $('tbtn-descend')?.classList.add('hidden');
    $('btn-pickup-sniper').classList.add('hidden');
    $('kill-feed').innerHTML = '';
    this.globalTopKills = 0;
    $('btn-endround').textContent = this.matchActive ? '⏹' : '▶开局';
    $('btn-endround').classList.toggle('start-ready', !this.matchActive);
    $('btn-ghost').classList.remove('active');
    $('btn-timestop').textContent = '⏸';

    // Show First-Entry Controls Guide (auto-fades after 1s, never blocks input!)
    const gc = $('guide-content');
    if (this.touchEnabled) {
      gc.innerHTML = '<span><b>左摇杆</b> 移动</span><span><b>👁 视角</b> 长按第三人称</span><span><b>⬆ 跳</b> 跳跃/二段跳</span><span><b>⚡ 冲刺</b> 短距冲刺(5s)</span><span><b>✨ 技能</b> 英雄技能(30s)</span><span><b>🪽 飞</b> 飞行10s(20s)</span><span><b>🔄 切武</b> 切枪/雷/剑/狙</span><span><b>🎯 瞄准</b> 开镜瞄准</span><span><b>🛌 趴下</b> 趴下隐蔽</span>';
    } else {
      const kb = this.keybinds;
      const fmtK = (c) => (c || '').replace('Key', '').replace('ShiftLeft', 'SHIFT').replace('ShiftRight', 'SHIFT').replace('Space', 'SPACE');
      gc.innerHTML = `<span><b>${kb.forward}/${kb.backward}/${kb.left}/${kb.right}</b> 移动</span><span><b>${fmtK(kb.jump)}</b> 跳跃/二段跳</span><span><b>${fmtK(kb.dash)}</b> 冲刺(5s)</span><span><b>${fmtK(kb.skill)}</b> 技能(30s)</span><span><b>${fmtK(kb.interact || 'KeyE')}</b> 拾取/驾驶</span><span><b>${fmtK(kb.reload)}</b> 换弹</span><span><b>${fmtK(kb.swap)}</b> 切武器</span><span><b>V</b> 1/3/2人称切换</span><span><b>Tab / T</b> 解锁鼠标 / 地图</span>`;
    }
    this._refreshSkillKeyLabels();
    const guideEl = $('controls-guide-overlay');
    clearTimeout(this._guideFadeTimer);
    clearTimeout(this._guideHideTimer);
    guideEl.classList.remove('hidden', 'fading');
    this._guideFadeTimer = setTimeout(() => guideEl.classList.add('fading'), 1000);
    this._guideHideTimer = setTimeout(() => guideEl.classList.add('hidden'), 1500);
    $('pc-skill-panel').classList.toggle('hidden', this.touchEnabled || this.myRole === 'spectator');

    this.effects.clear();
    for (const g of this.grenades) this.scene.remove(g.mesh);
    this.grenades.length = 0;
    for (const rk of this.rockets) this.scene.remove(rk.mesh);
    this.rockets.length = 0;
    for (const g of this.grenades) this.scene.remove(g.mesh);
    this.grenades.length = 0;
    for (const rk of this.rockets) this.scene.remove(rk.mesh);
    this.rockets.length = 0;
    if (this.player?.vehicle) { this.player.vehicle.occupiedBy = null; this.player.vehicle = null; }

    if (this.ai && this.ai.group) { this.scene.remove(this.ai.group); this.ai = null; }
    if (this.player?.tpsModel) this.scene.remove(this.player.tpsModel);
    for (const h of HEROES) {
      this.camera.remove(this.gunVMs[h.id]);
      this.camera.remove(this.gunVMLeft[h.id]);
      this.camera.remove(this.grenadeVMs[h.id]);
      this.camera.remove(this.swordVMs[h.id]);
      this.camera.remove(this.swordVMLeft[h.id]);
    }

    const hero = HEROES[this.selectedHeroIdx];
    const mode = GAME_MODES[this.modeId];
    this.viewMode = 0;

    const sp = this._getMySpawnPoint();

    const tpsModel = this._cloneHeroModel(hero.id, this.playType === 'online' ? this.myTeam : null);
    tpsModel.add(this._makeNameSprite(this.playerName, this.format === 'team' ? (this.myTeam === 'blue' ? '#2de2ff' : '#ff2e88') : hero.colorHex));
    if (this.myRole !== 'spectator') this.scene.add(tpsModel);

    this.player = {
      hero,
      pos: sp,
      vel: new THREE.Vector3(),
      yaw: Math.atan2(sp.x, sp.z),
      bodyYaw: Math.atan2(sp.x, sp.z),
      pitch: 0,
      onGround: false,
      jumpsLeft: 2,
      isProne: false,
      hp: mode.maxHp,
      maxHp: mode.maxHp,
      regenDelay: 0,
      invulnTimer: 3.0,
      respawnTimer: 0,
      killerId: null,
      hitFlashTimer: 0,
      healGlowTimer: 0,
      hpDelta: 0,
      hpDeltaTimer: 0,
      invisTimer: 0,
      dualTimer: 0,
      shieldTimer: 0,
      frostSkillTimer: 0,
      anonBoostTimer: 0,
      sakikoDomainTimer: 0,
      nadeHeat: 0,
      nadeOverheated: false,
      ghostMode: false,
      ammo: 30,
      magSize: 30,
      hasSniper: false,
      sniperAmmo: 0,
      specialWeapon: null,
      specialAmmo: 0,
      vehicle: null,
      vehicleWeapon: 'cannon',
      vehicleCannonAmmo: 3,
      vehicleCannonMag: 3,
      vehicleMgAmmo: 50,
      vehicleMgMag: 50,
      ramCd: 0,
      flyActive: false,
      reloading: false,
      reloadTimer: 0,
      fireCd: 0,
      grenades: mode.startGrenades,
      slot: mode.swordOnly ? 3 : 1, // 1: Gun, 2: Grenade, 3: Longsword, 4: Camo Sniper
      throwCd: 0,
      swordCd: 0,
      swordSwing: 0,
      swordIsVertical: true,
      lastSwingVertical: true,
      dashCd: 0,
      dashTimer: 0,
      dashDir: new THREE.Vector3(),
      skillCd: 0,
      flyCd: 0,
      flyEnergy: 5.0,
      isFlying: false,
      kills: 0,
      deaths: 0,
      tpsModel,
    };

    for (const rp of this.remotePlayers.values()) {
      rp.kills = 0; rp.deaths = 0; rp.hp = mode.maxHp;
      rp.inMatch = rp.role !== 'spectator';
      if (rp.inMatch) this.scene.add(rp.group);
    }

    this.camera.add(this.gunVMs[hero.id]);
    this.camera.add(this.gunVMLeft[hero.id]);
    this.camera.add(this.grenadeVMs[hero.id]);
    this.camera.add(this.swordVMs[hero.id]);
    this.camera.add(this.swordVMLeft[hero.id]);
    this.camera.add(this.sniperVM);
    this.camera.add(this.rpgVM);
    this.camera.add(this.shotgunVM);
    this.camera.add(this.gatlingVM);
    $('wpill-4').classList.add('hidden');
    $('wpill-5').classList.add('hidden');
    this._switchSlot(this.player.slot);

    $('weapon-pills').classList.toggle('hidden', mode.swordOnly);
    if ($('tbtn-swap')) $('tbtn-swap').classList.toggle('hidden', mode.swordOnly);
    this.arena.resetMatchSpawns(mode.maxHp);
    this.arena.setPickupsVisible(!mode.infinite && !mode.swordOnly);

    $('hud-mode-label').textContent = mode.label;
    $('hud-room-label').textContent = this.playType === 'online' ? `联机(${this.roomId})` : `1V1(${DIFFICULTIES[this.difficulty].label})`;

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
    $('hud-hero-name').textContent = this.playerName;

    this._announce('谁是大爆哥！', `${mode.label} · 出生享 3 秒无敌护罩`, '#ff9a2e');
    if (!this.touchEnabled) this._requestLock();
  }

  _cycleSlot() {
    if (!this.player) return;
    if (this.player.vehicle) {
      this.player.vehicleWeapon = this.player.vehicleWeapon === 'cannon' ? 'mg' : 'cannon';
      return;
    }
    const avail = [1, 2, 3];
    if (this.player.hasSniper) avail.push(4);
    if (this.player.specialWeapon) avail.push(5);
    const idx = avail.indexOf(this.player.slot);
    this._switchSlot(avail[(idx + 1) % avail.length]);
  }

  _switchSlot(slot) {
    if (!this.player) return;
    if (this.modeId === 'sword_only' && slot !== 4 && slot !== 5) slot = 3;
    if (slot === 4 && !this.player.hasSniper) slot = 1;
    if (slot === 5 && !this.player.specialWeapon) slot = 1;
    this.player.slot = slot;
    if (slot === 2 || slot === 3) {
      this.isAiming = false;
      $('scope-overlay').classList.remove('active');
    }
    this.player.reloading = false;
    $('reload-ring').classList.add('hidden');
    for (let i = 1; i <= 5; i++) $(`wpill-${i}`)?.classList.toggle('active', slot === i);
    if ($('tbtn-throw')) {
      $('tbtn-throw').textContent = slot === 1 ? '🔫 开枪' : slot === 2 ? '💣 丢雷' : slot === 3 ? '🗡 挥剑' : slot === 4 ? '🎯 狙击' : '🚀 特武';
    }
    this._applyViewMode();
  }

  _toggleProne() {
    if (!this.player) return;
    this.player.isProne = !this.player.isProne;
    if ($('tbtn-prone')) $('tbtn-prone').classList.toggle('active', this.player.isProne);
  }

  _tryInteract() {
    const p = this.player;
    if (!p) return false;
    if (p.vehicle) {
      const vh = p.vehicle;
      vh.occupiedBy = null;
      p.vehicle = null;
      const b = this.arena.bounds;
      const sideOffsets = [
        [2.9, 0], [-2.9, 0], [0, 2.9], [0, -2.9],
        [3.4, 2.0], [-3.4, -2.0],
      ];
      let placed = false;
      for (const [ox, oz] of sideOffsets) {
        const tx = THREE.MathUtils.clamp(vh.pos.x + ox, b.xMin + 0.6, b.xMax - 0.6);
        const tz = THREE.MathUtils.clamp(vh.pos.z + oz, b.zMin + 0.6, b.zMax - 0.6);
        const fy = this._getFloorHeightAt(tx, vh.pos.y + 1.0, tz);
        if (!this._collidesAt(tx, fy, tz, false)) {
          p.pos.set(tx, fy, tz);
          placed = true;
          break;
        }
      }
      if (!placed) p.pos.set(vh.pos.x, this._getFloorHeightAt(vh.pos.x, vh.pos.y + 1, vh.pos.z), vh.pos.z);
      $('vehicle-hud')?.classList.add('hidden');
      this._applyViewMode();
      return true;
    }
    for (const vh of this.arena.vehicles) {
      if (vh.active && !vh.occupiedBy && p.pos.distanceTo(vh.pos) < 4.0) {
        vh.occupiedBy = 'me';
        p.vehicle = vh;
        p.vehicleWeapon = 'cannon';
        p.isProne = false;
        p.isFlying = false;
        this.audio.playSkill('normal');
        this._applyViewMode();
        return true;
      }
    }
    for (const sn of this.arena.snipers) {
      if (sn.active && p.pos.distanceTo(sn.pos) < 2.9) {
        sn.active = false;
        sn.mesh.visible = false;
        sn.respawnTimer = 25.0;
        p.hasSniper = true;
        p.sniperAmmo = 8;
        $('wpill-4').classList.remove('hidden');
        this._switchSlot(4);
        this.audio.playSkill('normal');
        this._announce('🎯 获得迷彩绿狙击枪！', '8 发弹药 · 2 枪致命！', '#4dff6a');
        return true;
      }
    }
    for (const wp of this.arena.weaponPickups) {
      if (wp.active && p.pos.distanceTo(wp.pos) < 2.9) {
        const newKind = wp.kind;
        const defaultAmmo = newKind === 'rpg' ? 6 : newKind === 'shotgun' ? 14 : 200;
        const newAmmo = wp.ammo ?? defaultAmmo;
        if (p.specialWeapon && p.specialAmmo > 0) {
          // Swap held weapon with ground weapon!
          const oldKind = p.specialWeapon;
          const oldAmmo = p.specialAmmo;
          this.arena.setWeaponSlotKind(wp, oldKind, oldAmmo);
        } else {
          wp.active = false;
          wp.mesh.visible = false;
        }
        p.specialWeapon = newKind;
        p.specialAmmo = newAmmo;
        const label = newKind === 'rpg' ? '5火箭' : newKind === 'shotgun' ? '5散弹' : '5加特林';
        const fullLabel = newKind === 'rpg' ? '🚀 高爆火箭筒' : newKind === 'shotgun' ? '💥 重型散弹枪' : '🔥 加特林机枪';
        $('wpill-5').textContent = label;
        $('wpill-5').classList.remove('hidden');
        this._switchSlot(5);
        this.audio.playSkill('normal');
        this._announce(`获得 ${fullLabel}！`, `弹药: ${p.specialAmmo}`, '#ff9a2e');
        return true;
      }
    }
    return false;
  }

  _spawnAI(aiHero, mode) {
    const group = this._cloneHeroModel(aiHero.id);
    group.add(this._makeNameSprite(`${aiHero.shortName}[AI]`, aiHero.colorHex));
    group.position.copy(this.arena.spawnPoints[2]); // Opposite West spawn
    this.scene.add(group);
    this.ai = {
      hero: aiHero,
      group,
      hp: mode.maxHp,
      maxHp: mode.maxHp,
      regenDelay: 0,
      invulnTimer: 3.0,
      freezeTimer: 0,
      kills: 0,
      deaths: 0,
      strafeDir: 1,
      strafeTimer: 1.4,
      actionTimer: 1.2,
    };
  }

  _applyViewMode() {
    if (!this.player) return;
    const hId = this.player.hero.id;
    const dual = this.player.dualTimer > 0;
    const inThirdOrSecond = this.viewMode !== 0 || !!this.player.vehicle;
    const hideFpsVMs = inThirdOrSecond || this.ceremonyActive || this.myRole === 'spectator' || this.player.respawnTimer > 0;
    for (const h of HEROES) {
      this.gunVMs[h.id].visible = false;
      this.gunVMLeft[h.id].visible = false;
      this.grenadeVMs[h.id].visible = false;
      this.swordVMs[h.id].visible = false;
      this.swordVMLeft[h.id].visible = false;
    }
    this.gunVMs[hId].visible = !hideFpsVMs && this.player.slot === 1;
    this.gunVMLeft[hId].visible = !hideFpsVMs && this.player.slot === 1 && dual;
    this.grenadeVMs[hId].visible = !hideFpsVMs && this.player.slot === 2;
    this.swordVMs[hId].visible = !hideFpsVMs && this.player.slot === 3;
    this.swordVMLeft[hId].visible = !hideFpsVMs && this.player.slot === 3 && dual;
    this.sniperVM.visible = !hideFpsVMs && this.player.slot === 4;
    this.rpgVM.visible = !hideFpsVMs && this.player.slot === 5 && this.player.specialWeapon === 'rpg';
    this.shotgunVM.visible = !hideFpsVMs && this.player.slot === 5 && this.player.specialWeapon === 'shotgun';
    this.gatlingVM.visible = !hideFpsVMs && this.player.slot === 5 && this.player.specialWeapon === 'gatling';
    if (this.player.tpsModel) {
      this.player.tpsModel.visible = inThirdOrSecond && !this.player.vehicle && this.player.respawnTimer <= 0;
      this._updateHandWeapon(this.player.tpsModel, this.player.slot, this.player.specialWeapon);
    }
    if (this.viewMode === 2) {
      this.isAiming = false;
      $('scope-overlay').classList.remove('active');
    }
    $('crosshair')?.classList.toggle('hidden', this.viewMode === 2);
  }

  _toggleView() {
    this.viewMode = (this.viewMode + 1) % 3;
    this._applyViewMode();
    const label = this.viewMode === 0 ? '第一人称' : this.viewMode === 1 ? '第三人称（可攻击）' : '第二人称（仅观赏·禁攻击）';
    this._addKillFeed('📷 视角', label);
  }

  returnToLobby() {
    if (document.pointerLockElement) document.exitPointerLock();
    if (this.playType === 'online' && this.state !== 'lobby') this._wsSend({ type: 'leave_match' });
    this.state = 'lobby';
    this.timeStopped = false;
    this.localFreezeTimer = 0;
    this.isAiming = false;
    $('scope-overlay').classList.remove('active');
    this.audio.stopBGM();
    if (this.ai?.group) { this.scene.remove(this.ai.group); this.ai = null; }
    if (this.player?.tpsModel) this.scene.remove(this.player.tpsModel);
    for (const rp of this.remotePlayers.values()) { rp.inMatch = false; this.scene.remove(rp.group); }
    for (const g of this.grenades) this.scene.remove(g.mesh);
    this.grenades.length = 0;
    for (const rk of this.rockets) this.scene.remove(rk.mesh);
    this.rockets.length = 0;
    if (this.player?.vehicle) { this.player.vehicle.occupiedBy = null; this.player.vehicle = null; }
    for (const h of HEROES) {
      this.camera.remove(this.gunVMs[h.id]);
      this.camera.remove(this.gunVMLeft[h.id]);
      this.camera.remove(this.grenadeVMs[h.id]);
      this.camera.remove(this.swordVMs[h.id]);
      this.camera.remove(this.swordVMLeft[h.id]);
    }
    this.camera.remove(this.sniperVM);
    this.camera.remove(this.rpgVM);
    this.camera.remove(this.shotgunVM);
    this.camera.remove(this.gatlingVM);
    this.lobbyStage.visible = true;
    this.arena.setLobbyMode(true);
    $('vehicle-hud')?.classList.add('hidden');
    $('game-hud').classList.add('hidden');
    $('spectator-bar').classList.add('hidden');
    $('spectator-chat').classList.add('hidden');
    clearTimeout(this._guideFadeTimer);
    clearTimeout(this._guideHideTimer);
    this.mapExpanded = false;
    $('tactical-map-overlay').classList.add('hidden');
    $('controls-guide-overlay').classList.add('hidden');
    $('pc-skill-panel').classList.add('hidden');
    $('btn-pickup-sniper').classList.add('hidden');
    $('pause-modal').classList.add('hidden');
    $('gameover-modal').classList.add('hidden');
    $('timestop-banner').classList.add('hidden');
    $('lobby-ui').classList.remove('hidden');
  }

  _tryJump() {
    const p = this.player;
    if (!p) return;
    if (p.ghostMode) { p.vel.y = 10; return; }
    if (p.isFlying) {
      // Pressing Space during flight interrupts flight and drops immediately (can take off again with B!)
      p.isFlying = false;
      p.vel.y = Math.min(0, p.vel.y);
      return;
    }
    if (p.jumpsLeft > 0) {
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
    p.dashTimer = 0.14; // Half of previous 0.28s distance!
    p.vel.x = dir.x * p.hero.dash.power;
    p.vel.z = dir.z * p.hero.dash.power;
    this.effects.spawnBurst(p.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), p.hero.colorInt, 14, 8);
  }

  _refreshSkillKeyLabels() {
    const fmtK = (c) => (c || '').replace('Key', '').replace('ShiftLeft', 'SHIFT').replace('ShiftRight', 'SHIFT').replace('Space', 'SPACE').replace('ControlLeft', 'CTRL');
    const dashKey = document.querySelector('#pc-sk-dash .pc-sk-key');
    const heroKey = document.querySelector('#pc-sk-hero .pc-sk-key');
    const flyKey = document.querySelector('#pc-sk-fly .pc-sk-key');
    if (dashKey) dashKey.textContent = fmtK(this.keybinds.dash);
    if (heroKey) heroKey.textContent = fmtK(this.keybinds.skill);
    if (flyKey) flyKey.textContent = 'B';
  }

  _showSelfFloat(amount, isHeal = false) {
    const layer = $('self-float-layer');
    if (!layer) return;
    const el = document.createElement('div');
    el.className = `self-float-num ${isHeal ? 'heal' : 'dmg'}`;
    el.textContent = isHeal ? `+${amount}` : `-${amount}`;
    const rx = 50 + (Math.random() - 0.5) * 10;
    const ry = 44 + (Math.random() - 0.5) * 8;
    el.style.left = `${rx}%`;
    el.style.top = `${ry}%`;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 950);
  }

  _tryFly() {
    const p = this.player;
    if (!p || p.flyCd > 0 || p.isFlying || p.flyEnergy <= 0) return;
    p.isFlying = true;
    p.flyActive = true;
    this.audio.playSkill('normal');
    this._announce('🪽 飞行启动！', `剩余 ${p.flyEnergy.toFixed(1)}s（B上升 · N下落 · Space中断）`, '#2de2ff');
  }

  _tryHeroSkill() {
    const p = this.player;
    if (!p || p.skillCd > 0) return;
    p.skillCd = p.hero.skill.cooldown;
    const id = p.hero.id;
    this.audio.playSkill('ult');

    if (id === 'frost') {
      // 5s local time-stop within 11m (~1/8 dorm)
      p.frostSkillTimer = 5.0;
      this.effects.addShockwave(p.pos, 0x2de2ff, 11, 0.65);
      if (this.ai && this.ai.group.position.distanceTo(p.pos) <= 11) {
        this.ai.freezeTimer = 5.0;
      }
      if (this.playType === 'online') {
        this._wsSend({ type: 'local_timestop', x: p.pos.x, y: p.pos.y, z: p.pos.z });
      }
      this._announce('局部时停！', '11米内敌人被冻结 5 秒！', '#2de2ff');
    } else if (id === 'bastion') {
      // 5s invisibility (revealed on taking damage) + fragile decoy
      p.invisTimer = 5.0;
      const decoyId = Math.random().toString(36).slice(2);
      const dGroup = this._cloneHeroModel(id);
      dGroup.position.copy(p.pos);
      dGroup.rotation.y = p.yaw + Math.PI;
      this.scene.add(dGroup);
      this.decoys.push({ id: decoyId, group: dGroup, life: 10.0 });
      if (this.playType === 'online') {
        this._wsSend({ type: 'decoy_spawn', decoyId, hero: id, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw });
      }
      this._announce('光学隐身 + 假替身！', '隐身5秒（受击立即现身），替身一击即碎！', '#ff9a2e');
    } else if (id === 'shadow') {
      // Throw 20 grenades in all directions that explode immediately, 1-hit direct kill, no self-damage!
      const mode = GAME_MODES[this.modeId];
      const origin = p.pos.clone().add(new THREE.Vector3(0, 1.35, 0));
      for (let i = 0; i < 20; i++) {
        const ang = (i / 20) * Math.PI * 2;
        const speed = 13 + (i % 2) * 5;
        const vel = new THREE.Vector3(Math.cos(ang) * speed, 3.8 + (i % 3) * 1.4, Math.sin(ang) * speed);
        const start = origin.clone().add(new THREE.Vector3(Math.cos(ang) * 0.6, 0, Math.sin(ang) * 0.6));
        this._spawnGrenade(start, vel, 'me', 0xff2e88, 0.18, true, mode.maxHp);
        if (this.playType === 'online') {
          this._wsSend({ type: 'throw_nade', x: start.x, y: start.y, z: start.z, vx: vel.x, vy: vel.y, vz: vel.z, color: 0xff2e88 });
        }
      }
      this._announce('💣 爆裂雷阵！', '20 颗手雷（正中即秒杀 · 自身免疫）！', '#ff2e88');
    } else if (id === 'volt') {
      // 5s damage-immune shield
      p.shieldTimer = 5.0;
      this._announce('绝对免伤护盾！', '5 秒内免疫一切伤害！', '#2eff9c');
    } else if (id === 'sakiko') {
      // Oblivionis: Moonlight Domain (heal 40 + 11m AoE dmg/slow)
      p.sakikoDomainTimer = 5.0;
      const prevHp = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + 40);
      const healed = Math.max(0, Math.round(p.hp - prevHp));
      if (healed > 0) {
        p.healGlowTimer = 0.7; p.hpDelta = healed; p.hpDeltaTimer = 1.4;
        this._showSelfFloat(healed, true);
      }
      this.effects.addShockwave(p.pos, 0x7b8cff, 11, 0.7);
      if (this.ai && this.ai.group.position.distanceTo(p.pos) <= 11) {
        this.ai.freezeTimer = 2.0;
        this._damageAI(38);
      }
      for (const [pid, rp] of this.remotePlayers.entries()) {
        if (rp.inMatch && !(this.format === 'team' && rp.team === this.myTeam) && rp.group.position.distanceTo(p.pos) <= 11) {
          this._wsSend({ type: 'damage', target: pid, amount: 38 });
        }
      }
      this._announce('🎹 月光悲鸣曲！', '11m 月光领域震慑敌人 + 回复40生命！', '#7b8cff');
    } else if (id === 'anon') {
      // Anon: 10m Pink Guitar Shockwave (45 dmg) + 6s Speed & Dual Firepower
      p.anonBoostTimer = 6.0;
      p.dualTimer = 6.0;
      this._applyViewMode();
      this.effects.addShockwave(p.pos, 0xff7eb6, 10, 0.55);
      if (this.ai && this.ai.group.position.distanceTo(p.pos) <= 10) {
        this._damageAI(45);
      }
      for (const [pid, rp] of this.remotePlayers.entries()) {
        if (rp.inMatch && !(this.format === 'team' && rp.team === this.myTeam) && rp.group.position.distanceTo(p.pos) <= 10) {
          this._wsSend({ type: 'damage', target: pid, amount: 45 });
        }
      }
      this._announce('🎸 C位应援暴走！', '10m 音浪冲击 + 6秒移速与双倍射速！', '#ff7eb6');
    } else if (id === 'tomori') {
      // Tomori: 10m Sonic Freeze (2.5s) + Band-aid Heal 60 HP
      const prevHp = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + 60);
      const healed = Math.max(0, Math.round(p.hp - prevHp));
      if (healed > 0) {
        p.healGlowTimer = 0.9; p.hpDelta = healed; p.hpDeltaTimer = 1.4;
        this._showSelfFloat(healed, true);
      }
      this.effects.addShockwave(p.pos, 0x78b8ff, 10, 0.6);
      if (this.ai && this.ai.group.position.distanceTo(p.pos) <= 10) this.ai.freezeTimer = 2.5;
      if (this.playType === 'online') this._wsSend({ type: 'local_timestop', x: p.pos.x, y: p.pos.y, z: p.pos.z });
      this._announce('🎤 一辈子的呐喊！', '10m 声波控场 + 创可贴回复 60 生命！', '#78b8ff');
    } else if (id === 'soyo') {
      // Soyo: 5s Shield + 8m Bass Shockwave (35 dmg)
      p.shieldTimer = 5.0;
      this.effects.addShockwave(p.pos, 0xe8c56b, 8, 0.55);
      if (this.ai && this.ai.group.position.distanceTo(p.pos) <= 8) this._damageAI(35);
      for (const [pid, rp] of this.remotePlayers.entries()) {
        if (rp.inMatch && !(this.format === 'team' && rp.team === this.myTeam) && rp.group.position.distanceTo(p.pos) <= 8) {
          this._wsSend({ type: 'damage', target: pid, amount: 35 });
        }
      }
      this._announce('🎸 沉重贝斯壁垒！', '5 秒免伤护盾 + 8m 重低音震荡！', '#e8c56b');
    } else if (id === 'mutsumi') {
      // Mutsumi (Mortis): 5s Invis + Explosive Cucumber Decoy
      p.invisTimer = 5.0;
      const decoyId = Math.random().toString(36).slice(2);
      const dGroup = this._cloneHeroModel(id);
      dGroup.position.copy(p.pos);
      dGroup.rotation.y = p.yaw + Math.PI;
      this.scene.add(dGroup);
      this.decoys.push({ id: decoyId, group: dGroup, life: 10.0, explosive: true });
      if (this.playType === 'online') {
        this._wsSend({ type: 'decoy_spawn', decoyId, hero: id, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw });
      }
      this._announce('🥒 静谧人偶替身！', '隐身5秒（受击现身）+ 高爆黄瓜替身！', '#5cd68d');
    } else if (id === 'raana') {
      // Raana: Forward 9m Fan Slash (45 dmg) + Reset Dash CD!
      p.dashCd = 0;
      const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
      this.effects.addSwordSlashArc(p.pos.clone().addScaledVector(fwd, 2.2).add(new THREE.Vector3(0, 1.1, 0)), p.yaw, false, 0x6be5c5);
      this.effects.addShockwave(p.pos.clone().addScaledVector(fwd, 3.0), 0x6be5c5, 9, 0.45);
      if (this.ai && this.ai.group.position.distanceTo(p.pos) <= 9) this._damageAI(45);
      for (const [pid, rp] of this.remotePlayers.entries()) {
        if (rp.inMatch && !(this.format === 'team' && rp.team === this.myTeam) && rp.group.position.distanceTo(p.pos) <= 9) {
          this._wsSend({ type: 'damage', target: pid, amount: 45 });
        }
      }
      this._announce('🐱 抹茶猫猫乱舞！', '前方9m高爆音刃 + 冲刺冷却立即刷新！', '#6be5c5');
    }
  }

  _startReload() {
    const p = this.player;
    if (!p || p.reloading) return;
    if (p.vehicle) {
      if (p.vehicleWeapon === 'mg' && p.vehicleMgAmmo >= p.vehicleMgMag) return;
      if (p.vehicleWeapon === 'cannon' && p.vehicleCannonAmmo >= p.vehicleCannonMag) return;
      p.reloading = true;
      p.reloadTimer = p.vehicleWeapon === 'cannon' ? 1.8 : 1.4;
      this.audio.playReload();
      $('reload-ring').classList.remove('hidden');
      return;
    }
    if (p.ammo >= p.magSize) return;
    p.reloading = true;
    p.reloadTimer = 1.2;
    this.audio.playReload();
    $('reload-ring').classList.remove('hidden');
  }

  _handlePrimaryAttack(isInitial) {
    const p = this.player;
    if (!p || this.viewMode === 2 || this._isPlayerFrozen() || this.ceremonyActive || this.myRole === 'spectator' || p.respawnTimer > 0) return;
    if (p.vehicle) {
      this._fireVehicle();
      return;
    }
    if (p.slot === 1 || p.slot === 4) {
      this._fireGun(p.slot === 4);
    } else if (p.slot === 5) {
      this._fireSpecialWeapon();
    } else if (p.slot === 2 && isInitial) {
      this._throwGrenade();
    } else if (p.slot === 3 && isInitial) {
      this._swingSword();
    }
  }

  _fireVehicle() {
    const p = this.player;
    const vh = p?.vehicle;
    if (!vh || p.reloading || p.fireCd > 0) return;
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    this.raycaster.far = 160;
    const wallHits = this.raycaster.intersectObjects(this.arena.rayMeshes, false);
    const aimPt = wallHits.length > 0
      ? wallHits[0].point
      : this.raycaster.ray.origin.clone().addScaledVector(this.raycaster.ray.direction, 120);

    const muzzleBase = p.pos.clone().add(new THREE.Vector3(0, vh.kind === 'jet' ? 1.4 : 2.2, 0));
    const dir = aimPt.clone().sub(muzzleBase).normalize();
    const muzzle = muzzleBase.addScaledVector(dir, 2.6);

    if (p.vehicleWeapon === 'mg') {
      if (p.vehicleMgAmmo <= 0) { this._startReload(); return; }
      p.vehicleMgAmmo--;
      if (p.vehicleMgAmmo === 0) this._startReload();
      p.fireCd = 0.10;
      this.audio.playShot('bastion', false);
      this._fireRayShot(muzzle, Math.ceil(GAME_MODES[this.modeId].maxHp / 8), 0xffbe2e, false, 0, 0, vh);
    } else {
      if (p.vehicleCannonAmmo <= 0) { this._startReload(); return; }
      p.vehicleCannonAmmo--;
      if (p.vehicleCannonAmmo === 0) this._startReload();
      p.fireCd = vh.kind === 'jet' ? 0.55 : 0.95;
      this.audio.playRocket();
      this.cameraShake = Math.max(this.cameraShake, 0.45);
      const speed = vh.kind === 'jet' ? 68 : 54;
      const modeMax = GAME_MODES[this.modeId].maxHp;
      this._spawnRocket(muzzle, dir.multiplyScalar(speed), modeMax, 8.5, 0xff7722, true, vh);
    }
  }

  _fireSpecialWeapon() {
    const p = this.player;
    if (!p || !p.specialWeapon || p.fireCd > 0) return;
    if (p.specialAmmo <= 0) {
      p.specialWeapon = null;
      $('wpill-5').classList.add('hidden');
      this._switchSlot(1);
      return;
    }
    const kind = p.specialWeapon;
    p.specialAmmo--;
    if (kind === 'rpg') {
      p.fireCd = 0.95;
      this.audio.playRocket();
      this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
      this.raycaster.far = 160;
      const wallHits = this.raycaster.intersectObjects(this.arena.rayMeshes, false);
      const aimPt = wallHits.length > 0
        ? wallHits[0].point
        : this.raycaster.ray.origin.clone().addScaledVector(this.raycaster.ray.direction, 120);
      const muzzle = this.camera.position.clone().addScaledVector(this.raycaster.ray.direction, 1.3);
      const dir = aimPt.sub(muzzle).normalize();
      this._spawnRocket(muzzle, dir.multiplyScalar(48), GAME_MODES[this.modeId].maxHp, 8.5, 0xff5e2e, true, null);
    } else if (kind === 'shotgun') {
      p.fireCd = 0.65;
      this.audio.playShotgun();
      const muzzle = new THREE.Vector3(0.24, -0.15, -0.75).applyMatrix4(this.camera.matrixWorld);
      for (let i = 0; i < 6; i++) {
        const jx = (Math.random() - 0.5) * 0.08;
        const jy = (Math.random() - 0.5) * 0.08;
        this._fireRayShot(muzzle, 18, 0xffbe2e, false, jx, jy);
      }
    } else {
      // gatling
      p.fireCd = 0.065;
      this.audio.playShot('shadow', false);
      const muzzle = new THREE.Vector3(0.24, -0.15, -0.75).applyMatrix4(this.camera.matrixWorld);
      this._fireRayShot(muzzle, 14, 0x2de2ff, false, (Math.random() - 0.5) * 0.025, (Math.random() - 0.5) * 0.025);
    }
    if (p.specialAmmo <= 0) {
      p.specialWeapon = null;
      $('wpill-5').classList.add('hidden');
      setTimeout(() => { if (this.player && this.player.slot === 5) this._switchSlot(1); }, 250);
    }
  }

  _spawnRocket(pos, vel, dmg, radius, colorInt, isCannon = true, sourceVehicle = null) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshBasicMaterial({ color: colorInt })
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.rockets.push({ mesh, pos: pos.clone(), vel: vel.clone(), dmg, radius, colorInt, isCannon, sourceVehicle, life: 3.5 });
  }

  _damageVehicle(vh, dmg, attacker = 'me') {
    if (!vh || !vh.active || vh.hp <= 0) return;
    vh.hp = Math.max(0, vh.hp - dmg);
    this.arena.updateVehicleHpBar(vh);
    this._flashHitmarker();
    this.effects.spawnFloatingDamage(vh.pos.clone().add(new THREE.Vector3(0, 2.2, 0)), dmg, dmg >= 150, this.camera);
    if (vh.hp <= 0) {
      vh.active = false;
      vh.mesh.visible = false;
      this.audio.playHugeExplosion();
      this.effects.addMegaCannonExplosion(vh.pos, 0xff5522, 12.0);
      this.cameraShake = Math.max(this.cameraShake, 1.6);
      const expRadius = 12.0;
      const modeMax = GAME_MODES[this.modeId].maxHp;
      // Vehicle armor explosion kills anyone within blast radius (blocked by walls!), credited to attacker!
      if (this.ai && this.ai.hp > 0 && vh.pos.distanceTo(this.ai.group.position) < expRadius && !this._isBlockedByWall(vh.pos, this.ai.group.position)) {
        this._damageAI(modeMax * 1.5);
      }
      for (const [pid, rp] of this.remotePlayers.entries()) {
        if (!rp.inMatch || rp.dead) continue;
        if (this.format === 'team' && rp.team === this.myTeam) continue;
        if (vh.pos.distanceTo(rp.group.position) < expRadius && !this._isBlockedByWall(vh.pos, rp.group.position)) {
          this._wsSend({ type: 'damage', target: pid, amount: modeMax * 1.5 });
        }
      }
      if (vh.occupiedBy === 'me' && this.player) {
        vh.occupiedBy = null;
        this.player.vehicle = null;
        $('vehicle-hud')?.classList.add('hidden');
        this._announce('💥 载具被击毁！', '未能及时下车，连同载具一起阵亡！', '#ff3b5c');
        this._damagePlayer(99999, attacker);
      } else {
        if (this.player && this.player.respawnTimer <= 0 && vh.pos.distanceTo(this.player.pos) < expRadius && !this._isBlockedByWall(vh.pos, this.player.pos)) {
          this._damagePlayer(modeMax * 1.5, attacker);
        }
        vh.occupiedBy = null;
      }
    }
  }

  _fireRayShot(muzzle, dmg, tracerColor, isCrit = false, jx = 0, jy = 0, ignoreVehicle = null) {
    this.raycaster.setFromCamera(new THREE.Vector2(jx, jy), this.camera);
    this.raycaster.far = 140;
    const wallHits = this.raycaster.intersectObjects(this.arena.rayMeshes, false);
    const wallDist = wallHits.length > 0 ? wallHits[0].distance : 140;
    let endPt = this.raycaster.ray.origin.clone().addScaledVector(this.raycaster.ray.direction, wallDist);

    const rayHitsTarget = (basePos, isProneTarget = false) => {
      const dCam = this.camera.position.distanceTo(basePos);
      if (dCam >= wallDist) return null;
      const heights = isProneTarget ? [0.35] : [0.55, 1.15, 1.75];
      const rad = isProneTarget ? 0.55 : 0.85;
      for (const hOff of heights) {
        const pt = new THREE.Vector3(basePos.x, basePos.y + hOff, basePos.z);
        if (this.raycaster.ray.distanceToPoint(pt) < rad) return pt;
      }
      return null;
    };

    for (const vh of this.arena.vehicles) {
      if (!vh.active || vh === ignoreVehicle) continue;
      const vCenter = vh.pos.clone().add(new THREE.Vector3(0, 1.2, 0));
      if (this.camera.position.distanceTo(vCenter) < wallDist && this.raycaster.ray.distanceToPoint(vCenter) < 2.2) {
        this._damageVehicle(vh, dmg);
        endPt = vCenter;
        break;
      }
    }

    if (this.ai && this.ai.hp > 0) {
      const hitPt = rayHitsTarget(this.ai.group.position, false);
      if (hitPt) { this._damageAI(dmg); endPt = hitPt; }
    }
    for (const [pid, rp] of this.remotePlayers.entries()) {
      if (!rp.inMatch) continue;
      if (this.format === 'team' && rp.team === this.myTeam) continue;
      const hitPt = rayHitsTarget(rp.group.position, rp.isProne);
      if (hitPt) {
        this._wsSend({ type: 'damage', target: pid, amount: dmg });
        rp.hitFlashTimer = 0.25;
        this._setHitFlash(rp.group, true);
        this._flashHitmarker();
        this.effects.spawnFloatingDamage(hitPt, dmg, isCrit, this.camera);
        endPt = hitPt;
        break;
      }
    }
    this.effects.addFlyingTracer(muzzle, endPt, tracerColor);
  }

  _fireGun(isSniper = false) {
    const p = this.player;
    const mode = GAME_MODES[this.modeId];
    if (p.reloading || p.fireCd > 0) return;

    if (isSniper) {
      if (p.sniperAmmo <= 0) {
        p.hasSniper = false;
        $('wpill-4').classList.add('hidden');
        this._switchSlot(1);
        return;
      }
      p.sniperAmmo--;
      p.fireCd = 0.85;
      if (p.sniperAmmo === 0) {
        p.hasSniper = false;
        $('wpill-4').classList.add('hidden');
        setTimeout(() => { if (this.player && this.player.slot === 4) this._switchSlot(1); }, 350);
      }
    } else {
      if (p.ammo <= 0) { this._startReload(); return; }
      p.ammo--;
      if (p.ammo === 0) this._startReload();
      const dualMult = p.dualTimer > 0 ? 0.5 : 1.0;
      p.fireCd = 0.14 * dualMult;
    }

    this.audio.playShot(isSniper ? 'volt' : p.hero.id, isSniper);

    // Camo Sniper = 2-shot kill; Gun = 10-shot kill (scoped or unscoped)
    const dmg = isSniper ? Math.ceil(mode.maxHp / 2) : (mode.maxHp / 10);
    const muzzle = new THREE.Vector3(0.24, -0.15, -0.75).applyMatrix4(this.camera.matrixWorld);

    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    this.raycaster.far = 140;

    const wallHits = this.raycaster.intersectObjects(this.arena.rayMeshes, false);
    const wallDist = wallHits.length > 0 ? wallHits[0].distance : 140;
    let endPt = this.raycaster.ray.origin.clone().addScaledVector(this.raycaster.ray.direction, wallDist);

    // Check decoy hit (shatters in 1 hit!)
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      const dPos = d.group.position.clone().add(new THREE.Vector3(0, 1.1, 0));
      const distRay = this.raycaster.ray.distanceToPoint(dPos);
      const distCam = this.camera.position.distanceTo(dPos);
      if (distRay < 0.85 && distCam < wallDist) {
        this._removeDecoy(d.id);
        this._wsSend({ type: 'decoy_break', decoyId: d.id });
        endPt = dPos;
        break;
      }
    }

    // Capsule/multi-height hit check (smaller frontal hitbox when prone!)
    const rayHitsTarget = (basePos, isProneTarget = false) => {
      const dCam = this.camera.position.distanceTo(basePos);
      if (dCam >= wallDist) return null;
      const heights = isProneTarget ? [0.35] : [0.55, 1.15, 1.75];
      const rad = isProneTarget ? 0.55 : 0.85;
      for (const hOff of heights) {
        const pt = new THREE.Vector3(basePos.x, basePos.y + hOff, basePos.z);
        if (this.raycaster.ray.distanceToPoint(pt) < rad) return pt;
      }
      return null;
    };

    for (const vh of this.arena.vehicles) {
      if (!vh.active) continue;
      const vCenter = vh.pos.clone().add(new THREE.Vector3(0, 1.2, 0));
      if (this.camera.position.distanceTo(vCenter) < wallDist && this.raycaster.ray.distanceToPoint(vCenter) < 2.2) {
        this._damageVehicle(vh, dmg);
        endPt = vCenter;
        break;
      }
    }

    if (this.ai && this.ai.hp > 0) {
      const hitPt = rayHitsTarget(this.ai.group.position, false);
      if (hitPt) {
        this._damageAI(dmg);
        endPt = hitPt;
      }
    }

    for (const [pid, rp] of this.remotePlayers.entries()) {
      if (!rp.inMatch) continue;
      if (this.format === 'team' && rp.team === this.myTeam) continue; // Friendly fire off in Team mode!
      const hitPt = rayHitsTarget(rp.group.position, rp.isProne);
      if (hitPt) {
        this._wsSend({ type: 'damage', target: pid, amount: dmg });
        rp.hitFlashTimer = 0.25;
        this._setHitFlash(rp.group, true);
        this._flashHitmarker();
        this.effects.spawnFloatingDamage(hitPt, dmg, isSniper || this.isAiming, this.camera);
        endPt = hitPt;
        break;
      }
    }

    this.effects.addFlyingTracer(muzzle, endPt, isSniper ? 0x4dff6a : p.hero.colorInt);
  }

  _swingSword() {
    const p = this.player;
    const mode = GAME_MODES[this.modeId];
    if (p.swordCd > 0) return;

    const dualMult = p.dualTimer > 0 ? 0.5 : 1.0;
    p.swordCd = 0.48 * dualMult;
    p.swordSwing = 1.0;
    const isVertical = p.swordIsVertical;
    p.lastSwingVertical = isVertical;
    p.swordIsVertical = !p.swordIsVertical;
    this.audio.playKnifeSlash();

    const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const slashCenter = p.pos.clone().addScaledVector(fwd, 1.5);
    slashCenter.y += 1.15;
    this.effects.addSwordSlashArc(slashCenter, p.yaw, isVertical, p.hero.colorInt);

    if (this.playType === 'online') {
      this._wsSend({ type: 'sword_slash', x: slashCenter.x, y: p.pos.y, z: slashCenter.z, yaw: p.yaw, isVertical, color: p.hero.colorInt });
    }

    // Vertical: 90° front cone (dot >= 0.707); Horizontal: 180° front cone (dot >= 0)
    const minDot = isVertical ? 0.707 : 0.0;
    const dmg = Math.ceil(mode.maxHp / 3); // 3 hits kill!
    const range = 4.6;

    const canHitPos = (targetPos) => {
      if (targetPos.distanceTo(p.pos) > range) return false;
      const toT = targetPos.clone().sub(p.pos).setY(0).normalize();
      return fwd.dot(toT) >= minDot;
    };

    if (this.ai && this.ai.hp > 0 && canHitPos(this.ai.group.position)) {
      this._damageAI(dmg);
    }
    for (const [pid, rp] of this.remotePlayers.entries()) {
      if (!rp.inMatch) continue;
      if (this.format === 'team' && rp.team === this.myTeam) continue;
      if (canHitPos(rp.group.position)) {
        this._wsSend({ type: 'damage', target: pid, amount: dmg });
        rp.hitFlashTimer = 0.25;
        this._setHitFlash(rp.group, true);
        this._flashHitmarker();
        this.effects.spawnFloatingDamage(rp.group.position.clone().add(new THREE.Vector3(0, 1.6, 0)), dmg, true, this.camera);
      }
    }
  }

  _throwGrenade() {
    const p = this.player;
    const mode = GAME_MODES[this.modeId];
    if (!p || p.throwCd > 0 || mode.swordOnly) return;
    if (!mode.infinite && p.grenades <= 0) return;

    if (!mode.infinite) p.grenades--;
    p.throwCd = mode.throwCooldown * (p.dualTimer > 0 ? 0.5 : 1.0);
    this.audio.playDash();

    const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ')).normalize();
    const start = this.camera.position.clone().addScaledVector(dir, 0.9);
    const vel = dir.multiplyScalar(18.5);
    vel.y += 4.2;

    this._spawnGrenade(start, vel, 'me', p.hero.colorInt);
    if (this.playType === 'online') {
      this._wsSend({ type: 'throw_nade', x: start.x, y: start.y, z: start.z, vx: vel.x, vy: vel.y, vz: vel.z, color: p.hero.colorInt });
    }
  }

  _spawnGrenade(pos, vel, owner, colorInt = 0x8aa856, life = 0.72, noSelfDamage = false, customDamage = null) {
    // Olive-green body + hero-colored glowing ring
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x4b5d34, emissive: 0x2a361a, emissiveIntensity: 0.7, roughness: 0.5 })
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.04, 8, 16),
      new THREE.MeshBasicMaterial({ color: colorInt })
    );
    ring.rotation.x = Math.PI / 2;
    g.add(body, ring);
    g.position.copy(pos);
    this.scene.add(g);
    this.grenades.push({ mesh: g, vel, life, bounces: 0, owner, colorInt, noSelfDamage, customDamage });
  }

  _isBlockedByWall(fromPos, toPos) {
    const dir = new THREE.Vector3().subVectors(toPos, fromPos);
    const dist = dir.length();
    if (dist < 0.2) return false;
    this.raycaster.set(fromPos.clone().add(new THREE.Vector3(0, 0.35, 0)), dir.normalize());
    this.raycaster.far = dist - 0.2;
    const hits = this.raycaster.intersectObjects(this.arena.rayMeshes, false);
    return hits.length > 0;
  }

  _detonateGrenade(g) {
    const pos = g.mesh.position.clone();
    const mode = GAME_MODES[this.modeId];
    this.scene.remove(g.mesh);
    this.effects.addHugeExplosion(pos, 0x7a9a38, mode.nadeRadius || 8.5);
    this.audio.playHugeExplosion();
    this.cameraShake = Math.max(this.cameraShake, 0.5);

    const maxDmg = g.customDamage ?? mode.nadeDamage;
    if (g.owner === 'me') {
      if (this.ai && !this._isBlockedByWall(pos, this.ai.group.position.clone().add(new THREE.Vector3(0, 1, 0)))) {
        const d = this.ai.group.position.distanceTo(pos);
        if (d < mode.nadeRadius) {
          const dmg = d < 2.5 ? maxDmg : maxDmg * Math.max(0.2, 1 - d / mode.nadeRadius);
          this._damageAI(dmg);
        }
      }
      for (const [pid, rp] of this.remotePlayers.entries()) {
        if (!rp.inMatch) continue;
        if (this.format === 'team' && rp.team === this.myTeam) continue;
        if (this._isBlockedByWall(pos, rp.group.position.clone().add(new THREE.Vector3(0, 1, 0)))) continue;
        const d = rp.group.position.distanceTo(pos);
        if (d < mode.nadeRadius) {
          const dmg = d < 2.5 ? maxDmg : maxDmg * Math.max(0.2, 1 - d / mode.nadeRadius);
          this._wsSend({ type: 'damage', target: pid, amount: dmg });
          rp.hitFlashTimer = 0.25;
          this._setHitFlash(rp.group, true);
          this._flashHitmarker();
          this.effects.spawnFloatingDamage(rp.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)), dmg, false, this.camera);
        }
      }
    }

    if (!(g.noSelfDamage && g.owner === 'me')) {
      const pCenter = this.player.pos.clone().add(new THREE.Vector3(0, 1, 0));
      if (!this._isBlockedByWall(pos, pCenter)) {
        const dp = this.player.pos.distanceTo(pos);
        if (dp < mode.nadeRadius) {
          const mult = g.owner === 'me' ? 0.35 : 1.0;
          const base = dp < 2.5 ? maxDmg : maxDmg * Math.max(0.2, 1 - dp / mode.nadeRadius);
          this._damagePlayer(base * mult, g.owner);
        }
      }
    }
  }

  _removeDecoy(id) {
    const idx = this.decoys.findIndex((d) => d.id === id);
    if (idx !== -1) {
      this.effects.spawnBurst(this.decoys[idx].group.position.clone().add(new THREE.Vector3(0, 1, 0)), 0xff9a2e, 16, 8);
      this.scene.remove(this.decoys[idx].group);
      this.decoys.splice(idx, 1);
    }
  }

  _damageAI(dmg) {
    if (!this.ai || this.ai.hp <= 0 || this.ai.invulnTimer > 0) return;
    this.ai.regenDelay = 5.0;
    this.ai.hitFlashTimer = 0.22;
    this.ai.hpDelta = -Math.max(1, Math.round(dmg));
    this.ai.hpDeltaTimer = 1.4;
    this.ai.hp = Math.max(0, this.ai.hp - dmg);
    this.audio.playHit(false);
    this.audio.playHeroHurt(this.ai.hero.id);
    this._flashHitmarker();
    this.effects.spawnFloatingDamage(this.ai.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)), dmg, dmg >= 45, this.camera);
    if (this.ai.hp <= 0) {
      this.player.kills++;
      this.ai.deaths++;
      this.audio.playKill();
      this.audio.playHeroKillLine(this.player.hero.id);
      this._addKillFeed(this.playerName, `${this.ai.hero.shortName}[AI]`);
      const winTarget = this.modeId === 'infinite' ? 10 : 3;
      if (this.player.kills >= winTarget) {
        this._triggerVictoryCeremony([
          { id: 'me', name: this.playerName, portrait: this.player.hero.portrait, kills: this.player.kills, deaths: this.player.deaths },
          { id: 'ai', name: `${this.ai.hero.shortName}[AI]`, portrait: this.ai.hero.portrait, kills: this.ai.kills, deaths: this.ai.deaths },
        ]);
      } else {
        this.ai.downTimer = 2.2;
        this.ai.group.visible = false;
        this._spawnDeathBurst(this.ai.group.position, this.ai.hero.colorInt);
      }
    }
  }

  _damagePlayer(dmg, attacker) {
    const p = this.player;
    if (this.state !== 'playing' || p.invulnTimer > 0 || p.shieldTimer > 0 || p.ghostMode || p.respawnTimer > 0 || this.ceremonyActive) return;
    if (p.invisTimer > 0) {
      p.invisTimer = 0;
      this._announce('隐身被击破！', '受到攻击立即现身！', '#ff9a2e');
    }
    p.regenDelay = 5.0;
    p.hitFlashTimer = 0.25;
    const dInt = Math.max(1, Math.round(dmg));
    p.hpDelta = -dInt;
    p.hpDeltaTimer = 1.4;
    p.hp = Math.max(0, p.hp - dmg);
    this._showSelfFloat(dInt, false);
    this.audio.playHeroHurt(p.hero.id);
    const vig = $('damage-vignette');
    vig.classList.add('active');
    setTimeout(() => vig.classList.remove('active'), 180);

    if (p.hp <= 0) {
      if (this.matchActive) {
        p.deaths++;
        if (this.playType === 'online' && typeof attacker === 'number') {
          const killerRp = this.remotePlayers.get(attacker);
          const killerHeroId = killerRp?.hero?.id || 'frost';
          const voiceIdx = Math.floor(Math.random() * 3) + 1;
          this._wsSend({ type: 'kill', killer: attacker, victim: this.myPid, heroId: killerHeroId, voiceIdx });
        }
      }
      if (this.playType === 'ai' && this.ai) {
        this.ai.kills++;
        this._addKillFeed(`${this.ai.hero.shortName}[AI]`, this.playerName);
        const winTarget = this.modeId === 'infinite' ? 10 : 3;
        if (this.ai.kills >= winTarget) {
          this._triggerVictoryCeremony([
            { id: 'ai', name: `${this.ai.hero.shortName}[AI]`, portrait: this.ai.hero.portrait, kills: this.ai.kills, deaths: this.ai.deaths },
            { id: 'me', name: this.playerName, portrait: this.player.hero.portrait, kills: this.player.kills, deaths: this.player.deaths },
          ]);
          return;
        }
      }
      // 5-second death burst + killcam spectator before respawning!
      this._spawnDeathBurst(p.pos, this.format === 'team' ? (this.myTeam === 'blue' ? 0x2de2ff : 0xff2e88) : p.hero.colorInt);
      p.tpsModel.visible = false;
      p.respawnTimer = 5.0;
      p.killerId = attacker;
      this.isAiming = false;
      $('scope-overlay').classList.remove('active');
      this._applyViewMode();
      const kName = attacker === 'ai' ? `${this.ai?.hero.shortName}[AI]` : (this.remotePlayers.get(attacker)?.name || '对手');
      this._announce('💀 已阵亡', `正在旁观击杀者 ${kName} · 5 秒后复活`, '#ff2e88');
    }
  }

  _triggerVictoryCeremony(rankings) {
    if (this.ceremonyActive) return;
    this.ceremonyActive = true;
    this.mouseDown = false;
    this.isAiming = false;
    if (this.player?.vehicle) {
      this.player.vehicle.occupiedBy = null;
      this.player.vehicle = null;
      $('vehicle-hud')?.classList.add('hidden');
    }
    $('scope-overlay').classList.remove('active');
    this._applyViewMode();

    const sorted = [...rankings].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const winner = sorted[0];

    // Line up ALL players side-by-side at z=39.0 right in front of the South Squad Poster (z=41.8), clear of all obstacles!
    const p = this.player;
    let slotIdx = 0;
    const lineX = [-4.5, -1.5, 1.5, 4.5];
    if (p) {
      p.pos.set(lineX[slotIdx++ % 4], 0.2, 39.0);
      p.yaw = Math.PI;
      p.bodyYaw = Math.PI;
      p.pitch = 0.15;
      p.tpsModel.visible = true;
      p.tpsModel.position.copy(p.pos);
      p.tpsModel.rotation.set(0, Math.PI, 0);
      p.tpsModel.scale.setScalar(1.0);
    }
    if (this.ai) {
      this.ai.group.visible = true;
      this.ai.group.position.set(lineX[slotIdx++ % 4], 0.2, 39.0);
      this.ai.group.rotation.set(0, Math.PI, 0);
      this.ai.group.scale.setScalar(1.0);
    }
    for (const rp of this.remotePlayers.values()) {
      if (!rp.inMatch) continue;
      rp.group.visible = true;
      rp.group.position.set(lineX[slotIdx++ % 4], 0.2, 39.0);
      rp.group.rotation.set(0, Math.PI, 0);
      rp.group.scale.setScalar(1.0);
    }

    // Ascend #1 Super Da Bao Ge in front of portrait with golden aura + 100 radial grenades!
    const topPos = new THREE.Vector3(0, 6.2, 39.8);
    const goldAura = p?.tpsModel.getObjectByName('GoldAura');
    if (winner?.id === 'me' || winner?.name === this.playerName) {
      p.pos.copy(topPos);
      p.tpsModel.position.copy(topPos);
      p.tpsModel.rotation.set(0, Math.PI, 0); // Back facing portrait (+Z), front facing camera!
      if (goldAura) goldAura.visible = true;
    } else if (this.ai && winner?.id === 'ai') {
      this.ai.group.position.copy(topPos);
      this.ai.group.rotation.set(0, Math.PI, 0);
      const ga = this.ai.group.getObjectByName('GoldAura');
      if (ga) ga.visible = true;
    } else {
      for (const rp of this.remotePlayers.values()) {
        if (rp.name === winner?.name || rp.id === winner?.id) {
          rp.group.position.copy(topPos);
          rp.group.rotation.set(0, Math.PI, 0);
          const ga = rp.group.getObjectByName('GoldAura');
          if (ga) ga.visible = true;
        }
      }
    }

    // Launch 3 waves of 100 radial grenades from #1's spherical center!
    const launchCeremonyBurst = () => {
      for (let i = 0; i < 100; i++) {
        const phi = Math.acos(1 - 2 * (i + 0.5) / 100);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i;
        const dir = new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta),
          Math.cos(phi) * 0.65 + 0.35,
          Math.sin(phi) * Math.sin(theta)
        ).normalize();
        this._spawnGrenade(topPos.clone(), dir.multiplyScalar(14 + Math.random() * 10), 'ceremony', 0xffd447);
      }
    };
    launchCeremonyBurst();
    setTimeout(() => { if (this.ceremonyActive) launchCeremonyBurst(); }, 3200);
    setTimeout(() => { if (this.ceremonyActive) launchCeremonyBurst(); }, 6400);

    const b = $('global-announce-banner');
    b.textContent = `👑 ${winner?.name || '冠军'} 是超级大爆哥！！（${winner?.kills || 0}杀）`;
    b.classList.remove('hidden');

    setTimeout(() => {
      b.classList.add('hidden');
      this.ceremonyActive = false;
      this._showRankingsModal(sorted);
    }, 10000);
  }

  _triggerOnlineMatchOver() {
    let rankings;
    if (this.format === 'team') {
      const members = [
        { id: 'me', name: this.playerName, portrait: this.player.hero.portrait, kills: this.player.kills, deaths: this.player.deaths, team: this.myTeam, role: this.myRole },
      ];
      for (const rp of this.remotePlayers.values()) {
        members.push({ id: rp.id, name: rp.name, portrait: rp.hero.portrait, kills: rp.kills, deaths: rp.deaths, team: rp.team, role: rp.role });
      }
      const winTeam = this.teamWins.red >= this.teamWins.blue ? 'red' : 'blue';
      rankings = members
        .filter((m) => m.role !== 'spectator')
        .map((m) => ({
          ...m,
          name: `${m.team === 'blue' ? '🔵[蓝队]' : '🔴[红队]'} ${m.name}`,
          teamWins: this.teamWins[m.team] || 0,
        }))
        .sort((a, b) => (b.team === winTeam ? 1 : 0) - (a.team === winTeam ? 1 : 0) || b.teamWins - a.teamWins || b.kills - a.kills);
    } else {
      rankings = [
        { name: this.playerName, portrait: this.player.hero.portrait, kills: this.player.kills, deaths: this.player.deaths },
      ];
      for (const rp of this.remotePlayers.values()) {
        rankings.push({ name: rp.name, portrait: rp.hero.portrait, kills: rp.kills, deaths: rp.deaths });
      }
      rankings.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    }
    this._wsSend({ type: 'match_over', rankings });
    this._triggerVictoryCeremony(rankings);
  }

  _showRankingsModal(rankings) {
    this.state = 'gameover';
    this.isAiming = false;
    $('scope-overlay').classList.remove('active');
    if (document.pointerLockElement) document.exitPointerLock();

    const sorted = [...rankings].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    $('go-title').textContent = `🏆 ${sorted[0]?.name || ''} 获胜 · 最终排名`;
    $('go-kills').textContent = this.player?.kills ?? 0;
    $('go-deaths').textContent = this.player?.deaths ?? 0;

    const listEl = $('go-rankings');
    listEl.innerHTML = '';
    sorted.forEach((r, i) => {
      const row = document.createElement('div');
      row.className = 'rank-row' + (i === 0 ? ' top1' : '');
      row.innerHTML = `
        <div class="rank-left"><span>#${i + 1}</span><img src="${r.portrait}" /><span>${r.name}</span></div>
        <div><b>${r.kills}</b> 杀 / ${r.deaths} 死</div>
      `;
      listEl.appendChild(row);
    });
    $('gameover-modal').classList.remove('hidden');
  }

  _updateHandWeapon(group, slot, specialWeapon = '') {
    if (!group) return;
    const hg = group.getObjectByName('HandGun');
    const hn = group.getObjectByName('HandNade');
    const hs = group.getObjectByName('HandSword');
    const hsn = group.getObjectByName('HandSniper');
    const hrpg = group.getObjectByName('HandRPG');
    const hsh = group.getObjectByName('HandShotgun');
    const hgt = group.getObjectByName('HandGatling');
    if (hg) hg.visible = slot === 1;
    if (hn) hn.visible = slot === 2;
    if (hs) hs.visible = slot === 3;
    if (hsn) hsn.visible = slot === 4;
    if (hrpg) hrpg.visible = slot === 5 && specialWeapon === 'rpg';
    if (hsh) hsh.visible = slot === 5 && specialWeapon === 'shotgun';
    if (hgt) hgt.visible = slot === 5 && specialWeapon === 'gatling';
  }

  _getMoveDir() {
    const p = this.player;
    const kb = this.keybinds;
    let f = this.joyVec.y;
    let s = this.joyVec.x;
    if (this.keys[kb.forward] || this.keys['ArrowUp']) f += 1;
    if (this.keys[kb.backward] || this.keys['ArrowDown']) f -= 1;
    if (this.keys[kb.right] || this.keys['ArrowRight']) s += 1;
    if (this.keys[kb.left] || this.keys['ArrowLeft']) s -= 1;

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
    if (p.skillCd > 0) p.skillCd = Math.max(0, p.skillCd - dt);
    if (p.flyCd > 0) {
      p.flyCd = Math.max(0, p.flyCd - dt);
      if (p.flyCd === 0) p.flyEnergy = 5.0;
    }
    if (p.flyActive) {
      p.flyEnergy = Math.max(0, p.flyEnergy - dt);
      if (p.flyEnergy <= 0) {
        p.isFlying = false;
        p.flyActive = false;
        p.flyCd = 20.0;
      }
    }
    if ($('tbtn-descend')) $('tbtn-descend').classList.toggle('hidden', !(p.ghostMode || p.isFlying));
    if (p.fireCd > 0) p.fireCd = Math.max(0, p.fireCd - dt);
    if (p.throwCd > 0) p.throwCd = Math.max(0, p.throwCd - dt);
    if (p.swordCd > 0) p.swordCd = Math.max(0, p.swordCd - dt);
    if (p.swordSwing > 0) p.swordSwing = Math.max(0, p.swordSwing - dt * 5.0);
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.invisTimer > 0) p.invisTimer = Math.max(0, p.invisTimer - dt);
    if (p.shieldTimer > 0) p.shieldTimer = Math.max(0, p.shieldTimer - dt);
    if (p.frostSkillTimer > 0) p.frostSkillTimer = Math.max(0, p.frostSkillTimer - dt);
    if (p.anonBoostTimer > 0) p.anonBoostTimer = Math.max(0, p.anonBoostTimer - dt);
    if (p.sakikoDomainTimer > 0) p.sakikoDomainTimer = Math.max(0, p.sakikoDomainTimer - dt);
    if (p.healGlowTimer > 0) p.healGlowTimer = Math.max(0, p.healGlowTimer - dt);
    if (p.hpDeltaTimer > 0) {
      p.hpDeltaTimer = Math.max(0, p.hpDeltaTimer - dt);
      if (p.hpDeltaTimer === 0) p.hpDelta = 0;
    }
    if ($('heal-vignette')) $('heal-vignette').classList.toggle('active', p.healGlowTimer > 0);
    if (p.dualTimer > 0) {
      p.dualTimer = Math.max(0, p.dualTimer - dt);
      if (p.dualTimer === 0) this._applyViewMode();
    }

    // Grenade heat cooling
    if (p.nadeHeat > 0) {
      p.nadeHeat = Math.max(0, p.nadeHeat - 22 * dt);
      if (p.nadeOverheated && p.nadeHeat <= 30) p.nadeOverheated = false;
    }

    if (p.reloading) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        p.reloading = false;
        if (p.vehicle) {
          if (p.vehicleWeapon === 'cannon') p.vehicleCannonAmmo = p.vehicleCannonMag;
          else p.vehicleMgAmmo = p.vehicleMgMag;
        } else {
          p.ammo = p.magSize;
        }
        $('reload-ring').classList.add('hidden');
      }
    }

    // 5s out-of-combat -> 20% maxHp/s heal!
    if (p.regenDelay > 0) p.regenDelay -= dt;
    else if (p.hp < p.maxHp) {
      const prevInt = Math.ceil(p.hp);
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.20 * dt);
      const newInt = Math.ceil(p.hp);
      p.healGlowTimer = 0.45;
      if (newInt > prevInt) {
        const diff = newInt - prevInt;
        p.hpDelta = (p.hpDeltaTimer > 0 && p.hpDelta > 0) ? p.hpDelta + diff : diff;
        p.hpDeltaTimer = 1.4;
        this._showSelfFloat(diff, true);
      }
    }

    if (this.mouseDown && this.viewMode !== 2 && !this.ceremonyActive && p.respawnTimer <= 0 && this.myRole !== 'spectator') {
      if (p.vehicle) this._fireVehicle();
      else if (p.slot === 1 || p.slot === 4) this._fireGun(p.slot === 4);
      else if (p.slot === 5) this._fireSpecialWeapon();
      else if (p.slot === 2) this._throwGrenade();
      else if (p.slot === 3) this._swingSword();
    }

    const moveDir = this._getMoveDir();
    p.bodyYaw = p.yaw;
    const b = this.arena.bounds;

    if (p.ramCd > 0) p.ramCd = Math.max(0, p.ramCd - dt);

    if (p.vehicle) {
      const vh = p.vehicle;
      const vSpd = vh.kind === 'jet' ? 22.0 : vh.kind === 'apc' ? 16.0 : 9.0;
      p.vel.x = THREE.MathUtils.lerp(p.vel.x, moveDir.x * vSpd, Math.min(1, 8 * dt));
      p.vel.z = THREE.MathUtils.lerp(p.vel.z, moveDir.z * vSpd, Math.min(1, 8 * dt));
      if (vh.kind === 'jet') {
        let vy = 0;
        if (this.keys['KeyB'] || this.keys['Space']) vy += 13;
        if (this.keys['KeyN'] || this.keys['KeyC'] || this.keys['ControlLeft']) vy -= 13;
        p.vel.y = THREE.MathUtils.lerp(p.vel.y, vy, Math.min(1, 8 * dt));
        const ny = THREE.MathUtils.clamp(p.pos.y + p.vel.y * dt, 0.2, b.yMax - 2.2);
        if (!this._collidesAt(p.pos.x, ny, p.pos.z, false, 1.8, vh)) p.pos.y = ny; else p.vel.y = 0;
      } else {
        p.vel.y -= 24.5 * dt;
        const ny = p.pos.y + p.vel.y * dt;
        const fy = this._getFloorHeightAt(p.pos.x, ny, p.pos.z);
        p.pos.y = Math.max(fy, ny);
        if (p.pos.y <= fy) { p.vel.y = 0; p.onGround = true; }
      }
      const nx = p.pos.x + p.vel.x * dt;
      if (!this._collidesAt(nx, p.pos.y, p.pos.z, false, 1.9, vh)) p.pos.x = nx; else p.vel.x = 0;
      const nz = p.pos.z + p.vel.z * dt;
      if (!this._collidesAt(p.pos.x, p.pos.y, nz, false, 1.9, vh)) p.pos.z = nz; else p.vel.z = 0;
      p.pos.x = THREE.MathUtils.clamp(p.pos.x, b.xMin + 2.0, b.xMax - 2.0);
      p.pos.z = THREE.MathUtils.clamp(p.pos.z, b.zMin + 2.0, b.zMax - 2.0);
      vh.pos.copy(p.pos);
      vh.yaw = p.yaw;
      vh.mesh.position.copy(vh.pos);
      vh.mesh.rotation.y = vh.yaw;

      // Vehicle ramming: deals half max HP + knockback!
      const vMoveSpd = Math.hypot(p.vel.x, p.vel.z);
      if (vMoveSpd > 3.5 && p.ramCd <= 0) {
        const ramDmg = GAME_MODES[this.modeId].maxHp * 0.5;
        if (this.ai && this.ai.hp > 0 && p.pos.distanceTo(this.ai.group.position) < 3.2) {
          p.ramCd = 0.7;
          this._damageAI(ramDmg);
          const kb = this.ai.group.position.clone().sub(p.pos).setY(0).normalize().multiplyScalar(6.5);
          const kx = this.ai.group.position.x + kb.x, kz = this.ai.group.position.z + kb.z;
          if (!this._collidesAt(kx, this.ai.group.position.y, kz)) {
            this.ai.group.position.x = THREE.MathUtils.clamp(kx, b.xMin + 1, b.xMax - 1);
            this.ai.group.position.z = THREE.MathUtils.clamp(kz, b.zMin + 1, b.zMax - 1);
          }
          this.audio.playHit(true);
        }
        for (const [pid, rp] of this.remotePlayers.entries()) {
          if (!rp.inMatch || rp.dead) continue;
          if (this.format === 'team' && rp.team === this.myTeam) continue;
          if (p.pos.distanceTo(rp.group.position) < 3.2) {
            p.ramCd = 0.7;
            this._wsSend({ type: 'damage', target: pid, amount: ramDmg });
            this.audio.playHit(true);
            this.effects.spawnFloatingDamage(rp.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)), ramDmg, true, this.camera);
            break;
          }
        }
      }

      const vhud = $('vehicle-hud');
      if (vhud) {
        const wText = p.vehicleWeapon === 'mg'
          ? `🔫机枪 ${p.vehicleMgAmmo}/${p.vehicleMgMag}`
          : `💥炮弹 ${p.vehicleCannonAmmo}/${p.vehicleCannonMag}`;
        const jetTip = vh.kind === 'jet' ? ' · B升/N降(无限飞行)' : '';
        vhud.textContent = `🚜 ${vh.label} | HP: ${Math.ceil(vh.hp)}/${vh.maxHp} | ${wText} (Q切换 · R换弹 · 右键瞄准 · E下车${jetTip})`;
        vhud.classList.remove('hidden');
      }
    } else {
      $('vehicle-hud')?.classList.add('hidden');
      // 0.75x normal speed, 1.0x holding Longsword, 0.4x when Prone, +35% during Anon Boost!
      let spd = p.hero.speed * (p.isProne ? 0.4 : p.slot === 3 ? 1.0 : 0.75);
      if (p.anonBoostTimer > 0) spd *= 1.35;
      if (p.ghostMode) spd = p.hero.speed * 1.4;
      if (this.isAiming) spd *= 0.55;

      if (p.dashTimer > 0) {
        p.dashTimer -= dt;
        p.vel.x = p.dashDir.x * p.hero.dash.power;
        p.vel.z = p.dashDir.z * p.hero.dash.power;
      } else {
        const accel = p.onGround ? 14 : 7;
        p.vel.x = THREE.MathUtils.lerp(p.vel.x, moveDir.x * spd, Math.min(1, accel * dt));
        p.vel.z = THREE.MathUtils.lerp(p.vel.z, moveDir.z * spd, Math.min(1, accel * dt));
      }

      if (p.ghostMode) {
        let vy = 0;
        if (this.keys['Space']) vy += 11;
        if (this.keys['KeyC'] || this.keys['ControlLeft']) vy -= 11;
        p.vel.y = THREE.MathUtils.lerp(p.vel.y, vy, Math.min(1, 10 * dt));
        p.pos.addScaledVector(p.vel, dt);
        p.pos.y = Math.max(0.2, Math.min(b.yMax, p.pos.y));
        p.onGround = false;
        p.jumpsLeft = 2;
        p.pos.x = Math.max(b.xMin, Math.min(b.xMax, p.pos.x));
        p.pos.z = Math.max(b.zMin, Math.min(b.zMax, p.pos.z));
      } else if (p.isFlying) {
        let vy = 0;
        if (this.keys['KeyB']) vy += 9.5;
        if (this.keys['KeyN']) vy -= 9.5;
        p.vel.y = THREE.MathUtils.lerp(p.vel.y, vy, Math.min(1, 10 * dt));
        const nx = p.pos.x + p.vel.x * dt;
        if (!this._collidesAt(nx, p.pos.y, p.pos.z, p.isProne)) p.pos.x = nx; else p.vel.x = 0;
        const nz = p.pos.z + p.vel.z * dt;
        if (!this._collidesAt(p.pos.x, p.pos.y, nz, p.isProne)) p.pos.z = nz; else p.vel.z = 0;
        const ny = p.pos.y + p.vel.y * dt;
        const fy = this._getFloorHeightAt(p.pos.x, ny, p.pos.z);
        p.pos.y = Math.max(fy, Math.min(b.yMax, ny));
        p.onGround = p.pos.y <= fy + 0.02;
        p.jumpsLeft = 2;
        p.pos.x = Math.max(b.xMin, Math.min(b.xMax, p.pos.x));
        p.pos.z = Math.max(b.zMin, Math.min(b.zMax, p.pos.z));
      } else {
        p.vel.y -= 24.5 * dt;
        const nx = p.pos.x + p.vel.x * dt;
        const canStepX = !this._collidesAt(nx, p.pos.y, p.pos.z, p.isProne) &&
          !(p.isProne && p.onGround && p.pos.y > 0.1 && this._getFloorHeightAt(nx, p.pos.y, p.pos.z) < p.pos.y - 0.3);
        if (canStepX) p.pos.x = nx; else p.vel.x = 0;
        const nz = p.pos.z + p.vel.z * dt;
        const canStepZ = !this._collidesAt(p.pos.x, p.pos.y, nz, p.isProne) &&
          !(p.isProne && p.onGround && p.pos.y > 0.1 && this._getFloorHeightAt(p.pos.x, p.pos.y, nz) < p.pos.y - 0.3);
        if (canStepZ) p.pos.z = nz; else p.vel.z = 0;

        const prevY = p.pos.y;
        let nextY = prevY + p.vel.y * dt;
        if (p.vel.y > 0) {
          const cr = 0.42;
          const headH = p.isProne ? 0.75 : 1.72;
          for (const box of this.arena.colliders) {
            if (
              p.pos.x + cr > box.min.x && p.pos.x - cr < box.max.x &&
              p.pos.z + cr > box.min.z && p.pos.z - cr < box.max.z &&
              prevY + headH <= box.min.y + 0.18 && nextY + headH > box.min.y
            ) {
              nextY = Math.min(nextY, box.min.y - headH);
              p.vel.y = 0;
            }
          }
        }
        p.pos.y = nextY;
        const fy = this._getFloorHeightAt(p.pos.x, p.pos.y, p.pos.z);
        if (p.pos.y <= fy) { p.pos.y = fy; p.vel.y = 0; p.onGround = true; p.jumpsLeft = 2; }
        else p.onGround = false;

        p.pos.x = Math.max(b.xMin, Math.min(b.xMax, p.pos.x));
        p.pos.z = Math.max(b.zMin, Math.min(b.zMax, p.pos.z));

        // Jump Pads
        for (const pad of this.arena.jumpPads) {
          if (Math.hypot(p.pos.x - pad.pos.x, p.pos.z - pad.pos.z) < 1.8 && Math.abs(p.pos.y - pad.pos.y) < 1.0 && p.vel.y <= 2) {
            p.vel.y = pad.power;
            p.onGround = false;
            p.jumpsLeft = 1;
            this.audio.playJumpPad();
          }
        }
      }
    }

    // Random Medkits in ALL modes!
    for (const mk of this.arena.medkits) {
      if (mk.active && p.pos.distanceTo(mk.pos) < 2.0 && p.hp < p.maxHp) {
        mk.active = false; mk.mesh.visible = false; mk.respawnTimer = 10.0;
        const prevHp = p.hp;
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.35);
        const healed = Math.max(1, Math.round(p.hp - prevHp));
        p.healGlowTimer = 0.7;
        p.hpDelta = healed;
        p.hpDeltaTimer = 1.4;
        this._showSelfFloat(healed, true);
        this.audio.playSkill('normal');
      }
    }

    // Grenade Pickups (Limited mode)
    if (!mode.infinite && !mode.swordOnly) {
      for (const pk of this.arena.pickups) {
        if (pk.active && p.pos.distanceTo(pk.pos) < 2.0) {
          pk.active = false; pk.mesh.visible = false; pk.respawnTimer = 8.0;
          p.grenades = Math.min(mode.maxGrenades, p.grenades + 2);
          this.audio.playSkill('normal');
        }
      }
    }

    // Interactive Pickup / Vehicle Prompt (E key)
    let interactPrompt = '';
    if (!p.vehicle) {
      for (const vh of this.arena.vehicles) {
        if (vh.active && !vh.occupiedBy && p.pos.distanceTo(vh.pos) < 4.0) {
          interactPrompt = `🚜 驾驶 ${vh.label} (E)`;
          break;
        }
      }
      if (!interactPrompt) {
        for (const sn of this.arena.snipers) {
          if (sn.active && p.pos.distanceTo(sn.pos) < 2.9) { interactPrompt = '🎯 拾取迷彩狙击枪 (E)'; break; }
        }
      }
      if (!interactPrompt) {
        for (const wp of this.arena.weaponPickups) {
          if (wp.active && p.pos.distanceTo(wp.pos) < 2.9) {
            const nm = wp.kind === 'rpg' ? '🚀 高爆火箭筒' : wp.kind === 'shotgun' ? '💥 重型散弹枪' : '🔥 加特林机枪';
            interactPrompt = (p.specialWeapon && p.specialAmmo > 0) ? `🔄 交换 ${nm} (E)` : `拾取 ${nm} (E)`;
            break;
          }
        }
      }
    }
    const pBtn = $('btn-pickup-sniper');
    if (pBtn) {
      pBtn.classList.toggle('hidden', !interactPrompt);
      if (interactPrompt) pBtn.textContent = interactPrompt;
    }

    // Scope overlay & FOV (3x zoom for Camo Sniper, 1.8x for Gun/Special/Vehicle!)
    const scoped = this.isAiming && (p.vehicle || p.slot === 1 || p.slot === 4 || p.slot === 5);
    $('scope-overlay').classList.toggle('active', scoped);
    const targetFov = this.isAiming ? (p.slot === 4 && !p.vehicle ? 26 : 42) : 75;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, 14 * dt));
      this.camera.updateProjectionMatrix();
    }

    // Sword swing animation (Vertical top-to-bottom vs Horizontal right-to-left)
    const swR = this.swordVMs[p.hero.id];
    const swL = this.swordVMLeft[p.hero.id];
    if (p.swordSwing > 0) {
      if (p.lastSwingVertical) {
        swR.rotation.set(0.3 - (1 - p.swordSwing) * 1.85, 0.05, 0.0);
        swR.position.set(0.28, -0.22 - (1 - p.swordSwing) * 0.25, -0.52);
        swL.rotation.set(0.3 - (1 - p.swordSwing) * 1.85, -0.05, 0.0);
      } else {
        swR.rotation.set(-0.2, -1.2 + (1 - p.swordSwing) * 2.4, 1.38);
        swR.position.set(0.36 - (1 - p.swordSwing) * 0.45, -0.30, -0.52);
        swL.rotation.set(-0.2, 1.2 - (1 - p.swordSwing) * 2.4, -1.38);
      }
    } else {
      swR.rotation.set(-0.45, 0.15, 0.2);
      swR.position.set(0.34, -0.34, -0.48);
      swL.rotation.set(-0.45, -0.15, -0.2);
    }

    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.8);
    const sx = (Math.random() - 0.5) * this.cameraShake * 0.45;
    const sy = (Math.random() - 0.5) * this.cameraShake * 0.45;
    const eyeY = p.isProne ? 0.55 : 1.65;
    const eye = new THREE.Vector3(p.pos.x + sx, p.pos.y + eyeY + sy, p.pos.z);

    if (p.vehicle) {
      if (this.isAiming) {
        // 1st-person driver/gunner view when aiming in vehicle!
        this.camera.position.set(p.pos.x + sx, p.pos.y + (p.vehicle.kind === 'jet' ? 1.55 : 2.35) + sy, p.pos.z);
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = p.yaw;
        this.camera.rotation.x = p.pitch;
      } else {
        const dist = 7.6;
        const horiz = Math.cos(p.pitch) * dist;
        this.camera.position.set(
          p.pos.x + Math.sin(p.yaw) * horiz,
          Math.max(1.2, p.pos.y + 3.2 - Math.sin(p.pitch) * dist),
          p.pos.z + Math.cos(p.yaw) * horiz
        );
        this.camera.lookAt(p.pos.x, p.pos.y + 1.5, p.pos.z);
      }
    } else if (this.viewMode === 1 || this.viewMode === 2) {
      const dist = this.viewMode === 2 ? 3.8 : 4.8;
      const dirSign = this.viewMode === 2 ? -1 : 1;
      const horiz = Math.cos(p.pitch) * dist;
      this.camera.position.set(
        p.pos.x + dirSign * Math.sin(p.yaw) * horiz,
        Math.max(0.5, p.pos.y + 1.8 - dirSign * Math.sin(p.pitch) * dist),
        p.pos.z + dirSign * Math.cos(p.yaw) * horiz
      );
      this.camera.lookAt(p.pos.x, p.pos.y + 1.35, p.pos.z);
      p.tpsModel.position.copy(p.pos);
      p.tpsModel.rotation.y = p.bodyYaw + Math.PI;
      p.tpsModel.rotation.x = p.isProne ? -1.35 : 0;
      p.tpsModel.scale.setScalar(p.isProne ? 0.72 : 1.0);
      const sb = p.tpsModel.getObjectByName('ShieldBubble');
      if (sb) sb.visible = p.invulnTimer > 0 || p.shieldTimer > 0;
      const ha = p.tpsModel.getObjectByName('HealAura');
      if (ha) ha.visible = p.healGlowTimer > 0;
      this._updateHandWeapon(p.tpsModel, p.slot, p.specialWeapon);
      this._animateCharacterMove(p.tpsModel, Math.hypot(p.vel.x, p.vel.z), dt, p.isProne, p.respawnTimer > 0);
    } else {
      this.camera.position.copy(eye);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = p.yaw;
      this.camera.rotation.x = p.pitch;
    }

    if (this.playType === 'online') {
      this.netSyncTimer -= dt;
      if (this.netSyncTimer <= 0) {
        this.netSyncTimer = 0.05;
        this._wsSend({
          type: 'state', x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, bodyYaw: p.bodyYaw,
          hp: p.hp, kills: p.kills, deaths: p.deaths, slot: p.slot, sw: p.specialWeapon || '',
          prone: p.isProne, dead: p.respawnTimer > 0,
          invis: p.invisTimer > 0, shielded: p.invulnTimer > 0 || p.shieldTimer > 0,
          healing: p.healGlowTimer > 0,
        });
      }
    }
  }

  _updateAI(dt) {
    const ai = this.ai;
    if (!ai) return;
    if (ai.downTimer > 0) {
      ai.downTimer -= dt;
      ai.group.visible = false;
      if (ai.downTimer <= 0) {
        ai.hp = ai.maxHp;
        ai.invulnTimer = 3.0;
        ai.group.rotation.x = 0;
        ai.group.visible = true;
        ai.group.position.copy(this.arena.spawnPoints[Math.floor(Math.random() * 4)]);
      }
      return;
    }
    if (ai.hp <= 0) return;
    if (ai.invulnTimer > 0) ai.invulnTimer = Math.max(0, ai.invulnTimer - dt);
    if (ai.freezeTimer > 0) { ai.freezeTimer -= dt; return; }
    if (ai.regenDelay > 0) ai.regenDelay -= dt;
    else if (ai.hp < ai.maxHp) {
      const prevInt = Math.ceil(ai.hp);
      ai.hp = Math.min(ai.maxHp, ai.hp + ai.maxHp * 0.20 * dt);
      const newInt = Math.ceil(ai.hp);
      ai.healGlowTimer = 0.45;
      if (newInt > prevInt) {
        const diff = newInt - prevInt;
        ai.hpDelta = (ai.hpDeltaTimer > 0 && ai.hpDelta > 0) ? ai.hpDelta + diff : diff;
        ai.hpDeltaTimer = 1.4;
      }
    }
    const aiHa = ai.group.getObjectByName('HealAura');
    if (aiHa) aiHa.visible = (ai.healGlowTimer || 0) > 0;

    const sb = ai.group.getObjectByName('ShieldBubble');
    if (sb) sb.visible = ai.invulnTimer > 0;

    // If player is invisible, AI targets decoy or wanders!
    const targetPos = (this.player.invisTimer > 0 && this.decoys.length > 0)
      ? this.decoys[0].group.position
      : this.player.invisTimer > 0 ? null : this.player.pos;

    if (!targetPos) return;

    const diff = DIFFICULTIES[this.difficulty];
    const dx = targetPos.x - ai.group.position.x;
    const dz = targetPos.z - ai.group.position.z;
    const dist = Math.hypot(dx, dz) || 1;
    ai.group.rotation.y = Math.atan2(dx, dz);

    ai.strafeTimer -= dt;
    if (ai.strafeTimer <= 0) { ai.strafeDir *= -1; ai.strafeTimer = 1.2 + Math.random(); }

    const pref = this.modeId === 'sword_only' ? 3 : 14;
    const fwd = dist > pref + 2 ? 1 : dist < pref - 3 ? -0.7 : 0;
    const nx = dx / dist, nz = dz / dist;
    const sx = -nz * ai.strafeDir * 0.85, sz = nx * ai.strafeDir * 0.85;
    const spd = ai.hero.speed * diff.speedMult;

    const tx = ai.group.position.x + (nx * fwd + sx) * spd * dt;
    if (!this._collidesAt(tx, ai.group.position.y, ai.group.position.z)) ai.group.position.x = tx;
    const tz = ai.group.position.z + (nz * fwd + sz) * spd * dt;
    if (!this._collidesAt(ai.group.position.x, ai.group.position.y, tz)) ai.group.position.z = tz;
    this._animateCharacterMove(ai.group, spd * Math.hypot(fwd, 0.85), dt, false, ai.downTimer > 0);

    ai.actionTimer -= dt;
    if (ai.actionTimer <= 0) {
      ai.actionTimer = diff.fireInterval * (this.modeId === 'sword_only' ? 1.5 : 1.0);
      if (this.modeId === 'sword_only') {
        if (dist < 4.5) this._damagePlayer(Math.ceil(GAME_MODES.sword_only.maxHp / 3), 'ai');
      } else if (Math.random() < 0.25 && dist < 28) {
        const start = ai.group.position.clone().add(new THREE.Vector3(0, 1.5, 0));
        const aim = targetPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * diff.aimJitter, 0.8, (Math.random() - 0.5) * diff.aimJitter));
        const dir = aim.sub(start).normalize();
        const vel = dir.multiplyScalar(23); vel.y += 5.5;
        this._spawnGrenade(start, vel, 'ai', ai.hero.colorInt);
      } else if (dist < 42 && !this._isBlockedByWall(ai.group.position, targetPos)) {
        // AI shoots gun!
        const origin = ai.group.position.clone().add(new THREE.Vector3(0, 1.4, 0));
        const hitChance = this.difficulty === 'hell' ? 0.55 : this.difficulty === 'normal' ? 0.35 : 0.18;
        const end = targetPos.clone().add(new THREE.Vector3(0, 1.2, 0));
        this.effects.addTracer(origin, end, ai.hero.colorInt, 0.025, 0.08);
        if (Math.random() < hitChance) {
          this._damagePlayer(GAME_MODES[this.modeId].maxHp / 8, 'ai');
        }
      }
    }
  }

  _updateRockets(dt) {
    const b = this.arena.bounds;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rk = this.rockets[i];
      rk.life -= dt;
      rk.pos.addScaledVector(rk.vel, dt);
      rk.mesh.position.copy(rk.pos);
      let explode = rk.life <= 0 || rk.pos.y <= 0.15 ||
        rk.pos.x < b.xMin || rk.pos.x > b.xMax || rk.pos.z < b.zMin || rk.pos.z > b.zMax;
      let directAi = false;
      let directVehicle = null;
      if (!explode) {
        for (const box of this.arena.colliders) {
          if (box.containsPoint(rk.pos)) { explode = true; break; }
        }
      }
      if (!explode) {
        for (const vh of this.arena.vehicles) {
          if (vh.active && vh !== rk.sourceVehicle && rk.pos.distanceTo(vh.pos.clone().add(new THREE.Vector3(0, 1.2, 0))) < 2.3) {
            explode = true;
            directVehicle = vh;
            break;
          }
        }
      }
      if (!explode && this.ai && this.ai.hp > 0 && rk.pos.distanceTo(this.ai.group.position.clone().add(new THREE.Vector3(0, 1.1, 0))) < 1.5) {
        explode = true;
        directAi = true;
      }
      if (!explode) {
        for (const rp of this.remotePlayers.values()) {
          if (rp.inMatch && !rp.dead && rk.pos.distanceTo(rp.group.position.clone().add(new THREE.Vector3(0, 1.1, 0))) < 1.5) {
            explode = true; break;
          }
        }
      }
      if (explode) {
        this.audio.playHugeExplosion();
        this.effects.addMegaCannonExplosion(rk.pos, rk.colorInt, rk.radius);
        this.cameraShake = Math.max(this.cameraShake, 1.4);
        const modeMax = GAME_MODES[this.modeId].maxHp;
        if (this.ai && this.ai.hp > 0) {
          const d = rk.pos.distanceTo(this.ai.group.position);
          if ((directAi || d < 2.0 || d < rk.radius) && !this._isBlockedByWall(rk.pos, this.ai.group.position)) {
            if (directAi || d < 2.0) this._damageAI(modeMax); // Direct hit = 1-shot kill!
            else this._damageAI(rk.dmg * (1 - (d / rk.radius) * 0.45));
          }
        }
        // Self-damage for RPG / Vehicle Cannon (lower ratio 40%, blocked by wall!)
        if (this.player && this.player.respawnTimer <= 0 && !this.player.vehicle) {
          const dSelf = rk.pos.distanceTo(this.player.pos);
          if (dSelf < rk.radius && !this._isBlockedByWall(rk.pos, this.player.pos)) {
            const selfAmt = rk.dmg * 0.40 * (1 - (dSelf / rk.radius) * 0.45);
            this._damagePlayer(selfAmt, null);
          }
        }
        for (const vh of this.arena.vehicles) {
          if (!vh.active || vh === rk.sourceVehicle) continue;
          const d = rk.pos.distanceTo(vh.pos);
          if ((vh === directVehicle || d < rk.radius) && !this._isBlockedByWall(rk.pos, vh.pos)) {
            const shotsToKill = vh.kind === 'tank' ? 6 : vh.kind === 'apc' ? 5 : 3;
            const vDmg = Math.ceil(vh.maxHp / shotsToKill) * (vh === directVehicle || d < 3.0 ? 1.0 : 0.65);
            this._damageVehicle(vh, vDmg, 'me');
          }
        }
        for (const [pid, rp] of this.remotePlayers.entries()) {
          if (!rp.inMatch || rp.dead) continue;
          if (this.format === 'team' && rp.team === this.myTeam) continue;
          const d = rk.pos.distanceTo(rp.group.position);
          if (d < rk.radius && !this._isBlockedByWall(rk.pos, rp.group.position)) {
            const amt = d < 2.0 ? modeMax : rk.dmg * (1 - (d / rk.radius) * 0.45);
            this._wsSend({ type: 'damage', target: pid, amount: amt });
            this._flashHitmarker();
            this.effects.spawnFloatingDamage(rp.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)), amt, true, this.camera);
          }
        }
        this.scene.remove(rk.mesh);
        this.rockets.splice(i, 1);
      }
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

        if (pos.y < r) {
          pos.y = r;
          g.bounces++;
          g.life = 0;
          break;
        }

        const bounceWall = (axis, sign) => {
          g.bounces++;
          g.life = 0;
        };
        const b = this.arena.bounds;
        if (pos.x > b.xMax - r) { pos.x = b.xMax - r; bounceWall('x', -1); break; }
        if (pos.x < b.xMin + r) { pos.x = b.xMin + r; bounceWall('x', 1); break; }
        if (pos.z > b.zMax - r) { pos.z = b.zMax - r; bounceWall('z', -1); break; }
        if (pos.z < b.zMin + r) { pos.z = b.zMin + r; bounceWall('z', 1); break; }

        let hitCollider = false;
        for (const box of this.arena.colliders) {
          if (
            pos.x + r > box.min.x && pos.x - r < box.max.x &&
            pos.y + r > box.min.y && pos.y - r < box.max.y &&
            pos.z + r > box.min.z && pos.z - r < box.max.z
          ) {
            g.bounces++;
            g.life = 0;
            hitCollider = true;
            break;
          }
        }
        if (hitCollider) break;
      }

      if (g.life <= 0) {
        this.grenades.splice(i, 1);
        this._detonateGrenade(g);
      }
    }
  }

  _collidesAt(x, y, z, isProne = false, radiusOverride = null, ignoreVehicle = null) {
    const r = radiusOverride ?? (isProne ? 0.30 : 0.45);
    const h = isProne ? 0.72 : 1.7;
    for (const box of this.arena.colliders) {
      // Allow auto step-up onto stairs/steps up to 0.65m high!
      if (x + r > box.min.x && x - r < box.max.x && z + r > box.min.z && z - r < box.max.z && y + h > box.min.y + 0.1 && y + 0.65 < box.max.y) {
        return true;
      }
    }
    for (const vh of this.arena.vehicles) {
      if (!vh.active || vh === ignoreVehicle) continue;
      const vr = 1.9;
      if (Math.abs(x - vh.pos.x) < r + vr && Math.abs(z - vh.pos.z) < r + vr && y + h > vh.pos.y && y < vh.pos.y + 2.3) {
        return true;
      }
    }
    return false;
  }

  _getFloorHeightAt(x, y, z) {
    let bestY = 0;
    const r = 0.4;
    for (const box of this.arena.colliders) {
      if (x + r > box.min.x && x - r < box.max.x && z + r > box.min.z && z - r < box.max.z && box.max.y <= y + 0.72 && box.max.y > bestY) {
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
    $('hud-hp-text').textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    const hd = $('hud-hp-delta');
    if (hd) {
      if (p.hpDeltaTimer > 0 && p.hpDelta !== 0) {
        hd.textContent = p.hpDelta > 0 ? `+${p.hpDelta}` : `${p.hpDelta}`;
        hd.className = p.hpDelta > 0 ? 'heal' : 'dmg';
      } else {
        hd.textContent = '';
        hd.className = '';
      }
    }
    $('hud-ammo-text').textContent = p.slot === 4 ? `🎯 ${p.sniperAmmo}` : p.slot === 5 ? `🚀 ${p.specialAmmo}` : mode.swordOnly ? '🗡' : mode.infinite ? '🔫 ∞' : `🔫 ${p.ammo}`;
    $('hud-nade-text').textContent = mode.swordOnly ? '' : mode.infinite ? '💣 ∞' : `💣 ${p.grenades}`;
    this._drawRadar();
    $('hud-heat-text').classList.toggle('hidden', !p.nadeOverheated);
    $('hud-kills').textContent = p.kills;
    $('hud-deaths').textContent = p.deaths;

    if ($('tbtn-dash-cd')) $('tbtn-dash-cd').textContent = p.dashCd > 0 ? `${Math.ceil(p.dashCd)}s` : '';
    if ($('tbtn-skill-cd')) $('tbtn-skill-cd').textContent = p.skillCd > 0 ? `${Math.ceil(p.skillCd)}s` : '';
    if ($('tbtn-fly-cd')) $('tbtn-fly-cd').textContent = p.isFlying ? `${p.flyEnergy.toFixed(1)}s` : p.flyCd > 0 ? `${Math.ceil(p.flyCd)}s` : '';

    if (!this.touchEnabled && $('pc-skill-panel')) {
      const updSk = (boxId, valId, cd, activeTime = 0) => {
        const box = $(boxId), val = $(valId);
        if (!box || !val) return;
        box.classList.remove('on-cd', 'active-fx');
        if (activeTime > 0) {
          box.classList.add('active-fx');
          val.textContent = `${activeTime.toFixed(1)}s`;
        } else if (cd > 0) {
          box.classList.add('on-cd');
          val.textContent = `${Math.ceil(cd)}s`;
        } else {
          val.textContent = '就绪';
        }
      };
      const activeHeroTime = Math.max(p.frostSkillTimer, p.invisTimer, p.shieldTimer);
      updSk('pc-sk-dash', 'pc-cd-dash', p.dashCd);
      updSk('pc-sk-hero', 'pc-cd-hero', p.skillCd, activeHeroTime);
      updSk('pc-sk-fly', 'pc-cd-fly', p.flyCd, p.isFlying ? p.flyEnergy : 0);
    }

    // Skill / Controlled Countdown in Top-Right
    const stb = $('skill-timer-box');
    if (this.localFreezeTimer > 0) {
      stb.textContent = `❄ 被控 ${this.localFreezeTimer.toFixed(1)}s`;
      stb.className = 'controlled';
    } else if (this.timeStopped && !(this.playType === 'online' && this.isHost)) {
      stb.textContent = '⏸ 房主时停中';
      stb.className = 'controlled';
    } else if (p.frostSkillTimer > 0) {
      stb.textContent = `✨ 时停 ${p.frostSkillTimer.toFixed(1)}s`;
      stb.className = '';
    } else if (p.invisTimer > 0) {
      stb.textContent = `✨ 隐身 ${p.invisTimer.toFixed(1)}s`;
      stb.className = '';
    } else if (p.dualTimer > 0) {
      stb.textContent = `✨ 双持 ${p.dualTimer.toFixed(1)}s`;
      stb.className = '';
    } else if (p.shieldTimer > 0) {
      stb.textContent = `✨ 护盾 ${p.shieldTimer.toFixed(1)}s`;
      stb.className = '';
    } else {
      stb.className = 'hidden';
    }

    const sb = $('scoreboard-bar');
    sb.innerHTML = '';
    if (this.format === 'team' && this.playType === 'online') {
      let redK = this.myRole !== 'spectator' && this.myTeam === 'red' ? p.kills : 0;
      let blueK = this.myRole !== 'spectator' && this.myTeam === 'blue' ? p.kills : 0;
      for (const rp of this.remotePlayers.values()) {
        if (!rp.inMatch) continue;
        if (rp.team === 'blue') blueK += rp.kills;
        else redK += rp.kills;
      }
      const redDiv = document.createElement('div');
      redDiv.className = 'sb-chip';
      redDiv.style.borderColor = '#ff2e88';
      redDiv.innerHTML = `<div><div>🔴 红队 ${redK}/8杀 · ${this.teamWins.red}胜</div><div class="sb-hp"><div style="width:${Math.min(100, (redK / 8) * 100)}%;background:#ff2e88"></div></div></div>`;
      const blueDiv = document.createElement('div');
      blueDiv.className = 'sb-chip';
      blueDiv.style.borderColor = '#2de2ff';
      blueDiv.innerHTML = `<div><div>🔵 蓝队 ${blueK}/8杀 · ${this.teamWins.blue}胜</div><div class="sb-hp"><div style="width:${Math.min(100, (blueK / 8) * 100)}%;background:#2de2ff"></div></div></div>`;
      sb.appendChild(redDiv);
      sb.appendChild(blueDiv);
    } else {
      const chips = [{ name: this.playerName, img: p.hero.portrait, hp: p.hp / p.maxHp, hpNum: Math.ceil(p.hp), delta: p.hpDeltaTimer > 0 ? p.hpDelta : 0, k: p.kills }];
      if (this.ai) chips.push({ name: `${this.ai.hero.shortName}[AI]`, img: this.ai.hero.portrait, hp: this.ai.hp / this.ai.maxHp, hpNum: Math.ceil(this.ai.hp), delta: this.ai.hpDeltaTimer > 0 ? this.ai.hpDelta : 0, k: this.ai.kills });
      for (const rp of this.remotePlayers.values()) {
        if (!rp.inMatch) continue;
        chips.push({ name: rp.name, img: rp.hero.portrait, hp: rp.hp / mode.maxHp, hpNum: Math.ceil(rp.hp), delta: rp.hpDeltaTimer > 0 ? rp.hpDelta : 0, k: rp.kills });
      }
      for (const c of chips) {
        const d = document.createElement('div');
        d.className = 'sb-chip';
        const dHtml = c.delta !== 0 ? `<span style="color:${c.delta > 0 ? '#2eff9c' : '#ff3b5c'};font-weight:900;margin-left:3px;">${c.delta > 0 ? '+' + c.delta : c.delta}</span>` : '';
        d.innerHTML = `<img src="${c.img}" /><div><div>${c.name} ${c.k}杀 · <b>${c.hpNum}</b>${dHtml}</div><div class="sb-hp"><div style="width:${Math.max(0, c.hp * 100)}%"></div></div></div>`;
        sb.appendChild(d);
      }
    }

    // Update overhead 3D kill tags, live HP bars & global top-killer announcement
    let maxKills = p.kills;
    let leaderName = this.playerName;
    if (this.ai && this.ai.kills > maxKills) { maxKills = this.ai.kills; leaderName = `${this.ai.hero.shortName}[AI]`; }
    for (const rp of this.remotePlayers.values()) {
      if (rp.inMatch && rp.kills > maxKills) { maxKills = rp.kills; leaderName = rp.name; }
    }
    if (maxKills > this.globalTopKills) {
      this.globalTopKills = maxKills;
      const tr = $('top-record-banner');
      tr.textContent = `👑 新榜首！${leaderName} 达成 ${maxKills} 杀！`;
      tr.classList.remove('hidden');
      clearTimeout(this._trTimer);
      this._trTimer = setTimeout(() => tr.classList.add('hidden'), 2600);
    }

    const refreshTag = (group, name, colorHex, k, hpVal, maxHpVal, cacheObj) => {
      const isTop = maxKills > 0 && k === maxKills;
      const hpInt = Math.ceil(hpVal);
      const delta = (cacheObj.hpDeltaTimer || 0) > 0 ? (cacheObj.hpDelta || 0) : 0;
      if (cacheObj._tagKills !== k || cacheObj._tagHp !== hpInt || cacheObj._tagTop !== isTop || cacheObj._tagDelta !== delta) {
        cacheObj._tagKills = k;
        cacheObj._tagHp = hpInt;
        cacheObj._tagTop = isTop;
        cacheObj._tagDelta = delta;
        this._updateOverheadTag(group, name, colorHex, k, hpVal, maxHpVal, isTop, delta);
      }
    };
    refreshTag(p.tpsModel, this.playerName, p.hero.colorHex, p.kills, p.hp, p.maxHp, p);
    if (this.ai) refreshTag(this.ai.group, `${this.ai.hero.shortName}[AI]`, this.ai.hero.colorHex, this.ai.kills, this.ai.hp, this.ai.maxHp, this.ai);
    for (const rp of this.remotePlayers.values()) {
      if (rp.inMatch) refreshTag(rp.group, rp.name, rp.hero.colorHex, rp.kills, rp.hp, mode.maxHp, rp);
    }
  }

  _updateGrenadePreview() {
    const p = this.player;
    const show = this.state === 'playing' && p && p.slot === 2 && !this.modeId.includes('sword');
    if (!show) {
      for (const d of this.nadePreviewDots) d.visible = false;
      return;
    }
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ')).normalize();
    const pos = this.camera.position.clone().addScaledVector(dir, 0.9);
    const vel = dir.multiplyScalar(18.5);
    vel.y += 4.2;
    const dt = 0.045;
    for (let i = 0; i < this.nadePreviewDots.length; i++) {
      vel.y -= 22 * dt;
      pos.addScaledVector(vel, dt);
      this.nadePreviewDots[i].position.copy(pos);
      this.nadePreviewDots[i].visible = pos.y > 0.05;
    }
  }

  _addKillFeed(killerName, victimName) {
    const kf = $('kill-feed');
    if (!kf) return;
    const el = document.createElement('div');
    el.className = 'kf-line';
    el.textContent = `${killerName} ⚔ ${victimName}`;
    kf.appendChild(el);
    while (kf.children.length > 5) kf.firstChild.remove();
    setTimeout(() => { el.style.opacity = '0'; }, 1600);
    setTimeout(() => { el.remove(); }, 2100);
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

  _toggleTacticalMap(force) {
    this.mapExpanded = typeof force === 'boolean' ? force : !this.mapExpanded;
    $('tactical-map-overlay').classList.toggle('hidden', !this.mapExpanded);
    if (this.mapExpanded) this._drawTacticalMap();
  }

  _getRadarTargets() {
    const targets = [];
    if (this.ai && this.ai.hp > 0) {
      targets.push({ pos: this.ai.group.position, color: '#ff2e55', name: `${this.ai.hero.shortName}[AI]`, isAlly: false });
    }
    for (const rp of this.remotePlayers.values()) {
      if (!rp.inMatch || rp.dead) continue;
      const isAlly = this.format === 'team' && rp.team === this.myTeam;
      targets.push({ pos: rp.group.position, color: isAlly ? '#2de2ff' : '#ff2e55', name: rp.name, isAlly });
    }
    return targets;
  }

  _drawRadar() {
    const canvas = $('radar-canvas');
    if (!canvas || !this.player) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2); ctx.clip();

    const cos = Math.cos(this.player.yaw), sin = Math.sin(this.player.yaw), scale = 1.15;
    const toRadar = (wx, wz) => {
      const dx = wx - this.player.pos.x, dz = wz - this.player.pos.z;
      return [cx + (dx * cos - dz * sin) * scale, cy + (dx * sin + dz * cos) * scale];
    };

    // Draw rotated dorm beds & center table outlines for spatial orientation
    const drawRotatedRect = (rx, rz, rw, rd, fill) => {
      const corners = [
        toRadar(rx - rw / 2, rz - rd / 2),
        toRadar(rx + rw / 2, rz - rd / 2),
        toRadar(rx + rw / 2, rz + rd / 2),
        toRadar(rx - rw / 2, rz + rd / 2),
      ];
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(corners[0][0], corners[0][1]);
      for (let i = 1; i < 4; i++) ctx.lineTo(corners[i][0], corners[i][1]);
      ctx.closePath();
      ctx.fill();
    };

    drawRotatedRect(0, 0, 11, 7, 'rgba(255, 190, 60, 0.22)');
    if (this.arena?.bedSpots) {
      for (const b of this.arena.bedSpots) {
        drawRotatedRect(b.x, b.z, 11.5, 13, 'rgba(45, 226, 255, 0.16)');
      }
    }

    // Player FOV cone
    ctx.fillStyle = 'rgba(46, 255, 156, 0.16)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, cx - 4, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    // Targets (enemies & allies)
    for (const t of this._getRadarTargets()) {
      const dx = t.pos.x - this.player.pos.x, dz = t.pos.z - this.player.pos.z;
      const rx = (dx * cos - dz * sin) * scale, ry = (dx * sin + dz * cos) * scale;
      const d = Math.hypot(rx, ry);
      const maxR = cx - 5;
      const cl = d > maxR ? maxR / d : 1;
      const px = cx + rx * cl, py = cy + ry * cl;
      ctx.fillStyle = t.color;
      ctx.beginPath(); ctx.arc(px, py, d > maxR ? 3.5 : 3, 0, Math.PI * 2); ctx.fill();
      if (d > maxR) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    ctx.restore();

    // Outer ring & player arrow
    ctx.strokeStyle = 'rgba(45,226,255,0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2); ctx.stroke();

    ctx.fillStyle = '#2eff9c';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx - 3.5, cy + 3.5);
    ctx.lineTo(cx + 3.5, cy + 3.5);
    ctx.closePath();
    ctx.fill();

    if (this.mapExpanded) this._drawTacticalMap();
  }

  _drawTacticalMap() {
    const canvas = $('tactical-map-canvas');
    if (!canvas || !this.player) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const pad = 26, mapW = w - pad * 2, mapH = h - pad * 2;
    const toMap = (wx, wz) => [
      pad + ((wx + 52) / 104) * mapW,
      pad + ((wz + 43) / 86) * mapH,
    ];
    const scaleX = mapW / 104, scaleZ = mapH / 86;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#070d1b';
    ctx.fillRect(0, 0, w, h);

    // Arena floor & grid
    ctx.strokeStyle = 'rgba(45, 226, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let gx = -48; gx <= 48; gx += 8) {
      const [x] = toMap(gx, 0);
      ctx.beginPath(); ctx.moveTo(x, pad); ctx.lineTo(x, h - pad); ctx.stroke();
    }
    for (let gz = -40; gz <= 40; gz += 8) {
      const [, y] = toMap(0, gz);
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(w - pad, y); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(45, 226, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, pad, mapW, mapH);

    // North window & South mural labels
    ctx.fillStyle = 'rgba(45, 226, 255, 0.75)';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('北 · 全景窗', w / 2, 16);
    ctx.fillText('南 · 合照墙', w / 2, h - 8);

    // Beds & Stairs
    if (this.arena?.bedSpots) {
      for (const b of this.arena.bedSpots) {
        const [bx, bz] = toMap(b.x - 5.75, b.z - 6.5);
        ctx.fillStyle = 'rgba(45, 226, 255, 0.18)';
        ctx.strokeStyle = 'rgba(45, 226, 255, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.fillRect(bx, bz, 11.5 * scaleX, 13 * scaleZ);
        ctx.strokeRect(bx, bz, 11.5 * scaleX, 13 * scaleZ);

        // 1st-floor & 2nd-floor stairs
        const s1x = b.x + b.side * 7.0;
        const [sx1, sz1] = toMap(s1x - 1.05, b.z - 3.6);
        ctx.fillStyle = 'rgba(255, 212, 71, 0.28)';
        ctx.fillRect(sx1, sz1, 2.1 * scaleX, 7.6 * scaleZ);
        const s2x = b.x + b.side * 3.4;
        const [sx2, sz2] = toMap(s2x - 1.05, b.z + 0.1);
        ctx.fillStyle = 'rgba(255, 154, 46, 0.32)';
        ctx.fillRect(sx2, sz2, 2.1 * scaleX, 4.5 * scaleZ);
      }
    }

    // Center Table & Stools
    const [tx, tz] = toMap(-5.5, -3.5);
    ctx.fillStyle = 'rgba(255, 190, 60, 0.25)';
    ctx.strokeStyle = 'rgba(255, 190, 60, 0.65)';
    ctx.fillRect(tx, tz, 11 * scaleX, 7 * scaleZ);
    ctx.strokeRect(tx, tz, 11 * scaleX, 7 * scaleZ);
    ctx.fillStyle = '#ffd447';
    ctx.fillText('中央餐桌', w / 2, h / 2 + 4);

    // Water Dispenser
    const [wx, wz] = toMap(44.8, -3.2);
    ctx.fillStyle = 'rgba(68, 184, 255, 0.35)';
    ctx.fillRect(wx, wz, 3.4 * scaleX, 3.4 * scaleZ);

    // Active Snipers & Medkits
    if (this.arena?.snipers) {
      for (const sn of this.arena.snipers) {
        if (!sn.active) continue;
        const [mx, my] = toMap(sn.pos.x, sn.pos.z);
        ctx.fillStyle = '#4dff6a';
        ctx.fillText('🎯', mx, my + 4);
      }
    }
    if (this.arena?.medkits) {
      for (const mk of this.arena.medkits) {
        if (!mk.active) continue;
        const [mx, my] = toMap(mk.pos.x, mk.pos.z);
        ctx.fillStyle = '#2de2ff';
        ctx.fillText('➕', mx, my + 4);
      }
    }

    // Player FOV cone & directional arrow
    const [px, py] = toMap(this.player.pos.x, this.player.pos.z);
    const faceAngle = Math.atan2(-Math.cos(this.player.yaw), -Math.sin(this.player.yaw));
    ctx.fillStyle = 'rgba(46, 255, 156, 0.18)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, 68, faceAngle - 0.55, faceAngle + 0.55);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(faceAngle);
    ctx.fillStyle = '#2eff9c';
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, -5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Enemies & Allies with distance and height indicator
    for (const t of this._getRadarTargets()) {
      const [ex, ey] = toMap(t.pos.x, t.pos.z);
      const dist = Math.round(Math.hypot(t.pos.x - this.player.pos.x, t.pos.z - this.player.pos.z));
      const dy = t.pos.y - this.player.pos.y;
      const elev = dy > 2.5 ? '▲' : dy < -2.5 ? '▼' : '';

      ctx.fillStyle = t.color;
      ctx.beginPath(); ctx.arc(ex, ey, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${t.name} ${dist}m${elev}`, ex, ey - 9);
    }
  }

  _updateSpectatorCamera(targetPos, dt) {
    const yaw = this.player ? this.player.yaw : this.elapsed * 0.8;
    const pitch = this.player ? this.player.pitch : -0.35;
    const dist = 5.2;
    const horiz = Math.cos(pitch) * dist;
    const camPos = targetPos.clone().add(new THREE.Vector3(
      Math.sin(yaw) * horiz,
      Math.max(0.6, 1.8 - Math.sin(pitch) * dist),
      Math.cos(yaw) * horiz
    ));
    this.camera.position.lerp(camPos, Math.min(1, 14 * dt));
    this.camera.lookAt(targetPos.x, targetPos.y + 1.2, targetPos.z);
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    if (this.localFreezeTimer > 0) this.localFreezeTimer = Math.max(0, this.localFreezeTimer - dt);

    for (let i = this.decoys.length - 1; i >= 0; i--) {
      this.decoys[i].life -= dt;
      if (this.decoys[i].life <= 0) {
        this.scene.remove(this.decoys[i].group);
        this.decoys.splice(i, 1);
      }
    }

    if (!this.timeStopped) {
      const modeMax = GAME_MODES[this.modeId].maxHp;
      const ev = this.arena.update(dt, this.elapsed, !GAME_MODES[this.modeId].infinite && !GAME_MODES[this.modeId].swordOnly, this.state === 'lobby', modeMax);
      if (ev && this.state === 'playing') {
        if (ev.sniperRefreshed) {
          const txt = `🎯 迷彩狙击枪已刷新在【${ev.sniperRefreshed.join(' / ')}】，快去争夺！（8发）`;
          this._announce('🎯 狙击枪刷新！', `位置：${ev.sniperRefreshed.join(' / ')} · 8发弹药`, '#4dff6a');
          if (this.playType === 'online' && this.isHost) this._wsSend({ type: 'announce', text: txt });
        } else if (ev.weaponRefreshed) {
          const txt = `🔥 场内随机刷新了 ${ev.weaponRefreshed.count} 把【${ev.weaponRefreshed.label}】！`;
          this._announce('🔥 随机武器刷新！', `${ev.weaponRefreshed.label} × ${ev.weaponRefreshed.count}`, '#ff9a2e');
          if (this.playType === 'online' && this.isHost) this._wsSend({ type: 'announce', text: txt });
        } else if (ev.vehicleRefreshed) {
          const txt = `🚜 场内已刷新载具【${ev.vehicleRefreshed}】，按 E 驾驶！`;
          this._announce('🚜 随机载具降临！', `${ev.vehicleRefreshed}（按 E 驾驶）`, '#2de2ff');
          if (this.playType === 'online' && this.isHost) this._wsSend({ type: 'announce', text: txt });
        }
      }
      this._updateRockets(dt);
      this.effects.update(dt);
    }

    if (this.state === 'lobby') {
      if (this.lobbyAutoRotate && !this.isDraggingLobby) this.lobbyYaw += dt * 0.35;
      if (this.lobbyHeroMesh) this.lobbyHeroMesh.rotation.y = this.lobbyYaw;
      const dist = 4.7 / this.lobbyZoom;
      const camY = 5.65 + Math.sin(this.lobbyPitch) * dist * 0.6 + this.lobbyPanY;
      const camZ = Math.cos(this.lobbyPitch) * dist;
      this.camera.position.set(this.lobbyPanX, camY, camZ);
      this.camera.lookAt(this.lobbyPanX, 5.45 + this.lobbyPanY, 0);
    } else if (this.state === 'playing' && this.player) {
      const p = this.player;
      if (this.ceremonyActive) {
        this.camera.position.set(0, 4.8, 34.4);
        this.camera.lookAt(0, 6.8, 41.0);
        this._updateGrenades(dt);
      } else if (this.myRole === 'spectator') {
        const fighters = [...this.remotePlayers.values()].filter((r) => r.inMatch);
        if (fighters.length > 0) {
          const idx = ((this.specIndex % fighters.length) + fighters.length) % fighters.length;
          const target = fighters[idx];
          $('spec-target-name').textContent = `观战: ${target.name} (${idx + 1}/${fighters.length})`;
          this._updateSpectatorCamera(target.group.position, dt);
        } else {
          $('spec-target-name').textContent = '等待参战玩家进入...';
        }
        this._updateGrenades(dt);
      } else if (p.respawnTimer > 0) {
        // 5-second death burst + killcam spectator watching killer; skill CDs keep counting down!
        p.respawnTimer -= dt;
        if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);
        if (p.skillCd > 0) p.skillCd = Math.max(0, p.skillCd - dt);
        if (p.flyCd > 0) {
          p.flyCd = Math.max(0, p.flyCd - dt);
          if (p.flyCd === 0) p.flyEnergy = 5.0;
        }
        p.tpsModel.visible = false;
        const killerObj = p.killerId === 'ai' ? this.ai?.group : this.remotePlayers.get(p.killerId)?.group;
        if (killerObj) this._updateSpectatorCamera(killerObj.position, dt);
        if (this.playType === 'online') {
          this.netSyncTimer -= dt;
          if (this.netSyncTimer <= 0) {
            this.netSyncTimer = 0.08;
            this._wsSend({
              type: 'state', x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, bodyYaw: p.bodyYaw,
              hp: 0, kills: p.kills, deaths: p.deaths, slot: p.slot,
              prone: false, dead: true, invis: false, shielded: false,
            });
          }
        }
        if (p.respawnTimer <= 0) {
          const mode = GAME_MODES[this.modeId];
          p.hp = mode.maxHp; p.ammo = p.magSize; p.grenades = mode.startGrenades;
          p.invulnTimer = 3.0; p.isProne = false;
          p.invisTimer = 0; p.dualTimer = 0; p.shieldTimer = 0; p.frostSkillTimer = 0; p.isFlying = false; p.flyActive = false; p.flyEnergy = p.flyCd > 0 ? 0 : 5.0; p.dashTimer = 0; p.healGlowTimer = 0;
          p.vehicleCannonAmmo = p.vehicleCannonMag; p.vehicleMgAmmo = p.vehicleMgMag;
          if ($('heal-vignette')) $('heal-vignette').classList.remove('active');
          p.reloading = false; p.reloadTimer = 0; p.fireCd = 0;
          $('reload-ring').classList.add('hidden');
          // Lose sniper & random special weapon on respawn — must pick up again!
          p.hasSniper = false; p.sniperAmmo = 0;
          p.specialWeapon = null; p.specialAmmo = 0;
          $('wpill-4').classList.add('hidden');
          $('wpill-5').classList.add('hidden');
          if (p.slot === 4 || p.slot === 5) p.slot = mode.swordOnly ? 3 : 1;
          p.pos.copy(this._getMySpawnPoint());
          p.tpsModel.rotation.x = 0;
          this._switchSlot(p.slot);
          this._announce('重新部署', '获得 3 秒无敌护罩', '#2de2ff');
        }
      } else {
        const canAct = !this._isPlayerFrozen();
        if (canAct) {
          this._updatePlayer(dt);
        } else {
          this.camera.rotation.order = 'YXZ';
          this.camera.rotation.y = p.yaw;
          this.camera.rotation.x = p.pitch;
        }
      }

      // Hit red flash & delta decay on AI & remote players
      if (this.ai) {
        if (this.ai.healGlowTimer > 0) this.ai.healGlowTimer = Math.max(0, this.ai.healGlowTimer - dt);
        if (this.ai.hpDeltaTimer > 0) this.ai.hpDeltaTimer = Math.max(0, this.ai.hpDeltaTimer - dt);
        if (this.ai.hitFlashTimer > 0) {
          this.ai.hitFlashTimer = Math.max(0, this.ai.hitFlashTimer - dt);
          this._setHitFlash(this.ai.group, this.ai.hitFlashTimer > 0);
        }
      }
      for (const rp of this.remotePlayers.values()) {
        if (rp.hpDeltaTimer > 0) rp.hpDeltaTimer = Math.max(0, rp.hpDeltaTimer - dt);
        if (rp._moveDecay > 0) {
          rp._moveDecay = Math.max(0, rp._moveDecay - dt);
          if (rp._moveDecay === 0) rp._lastMoveSpeed = 0;
        }
        if (rp.inMatch) this._animateCharacterMove(rp.group, rp._lastMoveSpeed || 0, dt, rp.isProne, rp.dead);
        if (rp.hitFlashTimer > 0) {
          rp.hitFlashTimer = Math.max(0, rp.hitFlashTimer - dt);
          this._setHitFlash(rp.group, rp.hitFlashTimer > 0);
        }
      }

      this._updateGrenadePreview();
      if (!this.timeStopped && !this.ceremonyActive) {
        if (this.playType === 'ai') this._updateAI(dt);
        this._updateGrenades(dt);
      }
      this._updateHUD();
    } else {
      for (const d of this.nadePreviewDots) d.visible = false;
    }

    this.composer.render();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new DaBaoGeGame();
});
