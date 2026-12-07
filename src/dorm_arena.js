import * as THREE from 'three';

export class GiantDormArena {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.colliders = []; // Array<THREE.Box3>
    this.rayMeshes = [];
    this.pickups = [];
    this.medkits = [];
    this.snipers = [];
    this.weaponPickups = [];
    this.jumpPads = [];
    this.vehicles = [];
    this.fanGroup = null;

    this.bounds = { xMin: -50.2, xMax: 50.2, zMin: -41.8, zMax: 41.2, yMax: 26.8 };

    // 4 spawn points: East, South, West, North
    this.spawnPoints = [
      new THREE.Vector3(44, 0.2, 0),
      new THREE.Vector3(0, 0.2, 36),
      new THREE.Vector3(-44, 0.2, 0),
      new THREE.Vector3(0, 0.2, -36),
    ];
  }

  _makeTileTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#d4cab8';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(110, 100, 88, 0.35)';
    ctx.lineWidth = 4;
    for (let i = 0; i <= 512; i += 128) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(22, 18);
    return tex;
  }

  _addBox(w, h, d, x, y, z, mat, isSolid = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    if (isSolid) {
      mesh.updateMatrixWorld();
      this.colliders.push(new THREE.Box3().setFromObject(mesh));
      this.rayMeshes.push(mesh);
    }
    return mesh;
  }

  _buildCamoSniperMesh() {
    const g = new THREE.Group();
    const camoMat = new THREE.MeshStandardMaterial({ color: 0x3b5e2b, roughness: 0.45, metalness: 0.4 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x161d14, metalness: 0.7, roughness: 0.3 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 1.55), camoMat);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.1, 10), darkMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.04, -1.2);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.45, 10), darkMat);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.19, -0.1);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.9, 0.05, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x4dff6a })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.2;
    g.add(body, barrel, scope, ring);
    return g;
  }

  _buildSpecialWeaponMesh(kind) {
    const g = new THREE.Group();
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.7, roughness: 0.3 });
    let ringColor = 0xff4d4d;
    if (kind === 'rpg') {
      ringColor = 0xff5e2e;
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.5, 12), new THREE.MeshStandardMaterial({ color: 0x4c5e38, roughness: 0.5 }));
      tube.rotation.x = Math.PI / 2;
      const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.42, 12), new THREE.MeshStandardMaterial({ color: 0xd9381e, roughness: 0.4 }));
      warhead.rotation.x = -Math.PI / 2;
      warhead.position.z = -0.92;
      g.add(tube, warhead);
    } else if (kind === 'shotgun') {
      ringColor = 0xffbe2e;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 1.25), new THREE.MeshStandardMaterial({ color: 0x6b3e26, roughness: 0.6 }));
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 10), darkMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.06, -0.7);
      g.add(body, barrel);
    } else {
      // gatling
      ringColor = 0x2de2ff;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.9), darkMat);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 8), new THREE.MeshStandardMaterial({ color: 0x8ea0b8, metalness: 0.85 }));
        b.rotation.x = Math.PI / 2;
        b.position.set(Math.cos(a) * 0.07, Math.sin(a) * 0.07, -0.8);
        g.add(b);
      }
      g.add(body);
    }
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.9, 0.055, 8, 24),
      new THREE.MeshBasicMaterial({ color: ringColor })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.22;
    g.add(ring);
    return g;
  }

  buildVehicleMesh(kind) {
    const g = new THREE.Group();
    if (kind === 'tank') {
      const armor = new THREE.MeshStandardMaterial({ color: 0x3b5332, roughness: 0.55, metalness: 0.4 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x1b2019, roughness: 0.7 });
      const hull = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.25, 4.8), armor);
      hull.position.y = 0.85;
      const treadL = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 5.1), dark);
      treadL.position.set(-1.65, 0.45, 0);
      const treadR = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 5.1), dark);
      treadR.position.set(1.65, 0.45, 0);
      const turret = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.85, 2.3), armor);
      turret.position.set(0, 1.85, 0.15);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 3.2, 12), dark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 1.88, -2.2);
      g.add(hull, treadL, treadR, turret, barrel);
    } else if (kind === 'jet') {
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x4b627d, roughness: 0.35, metalness: 0.65 });
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x2de2ff, roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.75 });
      const fuse = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 4.8), bodyMat);
      fuse.position.y = 1.2;
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.6, 8), bodyMat);
      nose.rotation.x = -Math.PI / 2;
      nose.position.set(0, 1.15, -3.1);
      const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.65, 1.5), glassMat);
      cockpit.position.set(0, 1.75, -0.8);
      const wings = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, 1.7), bodyMat);
      wings.position.set(0, 1.15, 0.3);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.2, 1.1), bodyMat);
      tail.position.set(0, 2.0, 1.9);
      g.add(fuse, nose, cockpit, wings, tail);
    } else {
      // apc (armored car)
      const apcMat = new THREE.MeshStandardMaterial({ color: 0x5c646d, roughness: 0.5, metalness: 0.5 });
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.8 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.35, 4.4), apcMat);
      body.position.y = 1.15;
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.75, 0.55, 12), apcMat);
      turret.position.set(0, 2.05, -0.2);
      const mg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.8, 8), wheelMat);
      mg.rotation.x = Math.PI / 2;
      mg.position.set(0, 2.1, -1.3);
      g.add(body, turret, mg);
      for (const wx of [-1.45, 1.45]) {
        for (const wz of [-1.4, 1.4]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.45, 12), wheelMat);
          w.rotation.z = Math.PI / 2;
          w.position.set(wx, 0.55, wz);
          g.add(w);
        }
      }
    }
    return g;
  }

  build() {
    const floorMat = new THREE.MeshStandardMaterial({ map: this._makeTileTexture(), roughness: 0.65, metalness: 0.08 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.85 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x9c6b3f, roughness: 0.72 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3c22, roughness: 0.75 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x262d3a, roughness: 0.4, metalness: 0.65 });
    const bedSheetMat = new THREE.MeshStandardMaterial({ color: 0x7da4d4, roughness: 0.85 });
    const curtainMat = new THREE.MeshStandardMaterial({ color: 0x2d6bc4, roughness: 0.7, side: THREE.DoubleSide });
    const acMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.35 });
    const coverMat = new THREE.MeshStandardMaterial({ color: 0x4b5d73, roughness: 0.6, metalness: 0.25 });
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x364254, roughness: 0.5, metalness: 0.45 });

    // Expanded 104 x 86 Mega Dorm Arena
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(104, 86), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    this.rayMeshes.push(floor);

    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(104, 86), wallMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 28;
    this.group.add(ceil);

    // Perimeter Walls (x = +-52, z = +-43)
    this._addBox(104, 28, 1.5, 0, 14, 43, wallMat);
    this._addBox(1.5, 28, 86, -52, 14, 0, wallMat);
    this._addBox(1.5, 28, 86, 52, 14, 0, wallMat);
    // North Wall with Large Window Opening (x: -14..14, y: 5..19)
    this._addBox(38, 28, 1.5, -33, 14, -43, wallMat);
    this._addBox(38, 28, 1.5, 33, 14, -43, wallMat);
    this._addBox(28, 5, 1.5, 0, 2.5, -43, wallMat);
    this._addBox(28, 9, 1.5, 0, 23.5, -43, wallMat);

    // Solid Window Sill & Window Top Ledge (allow standing/perching!)
    this._addBox(28, 0.55, 3.2, 0, 4.9, -41.4, woodMat, true);
    this._addBox(28, 0.55, 3.4, 0, 18.8, -41.2, acMat, true);

    // Blue Dorm Curtains & Giant AC
    this._addBox(6.0, 14.5, 0.4, -11.5, 12.0, -41.8, curtainMat, false);
    this._addBox(6.0, 14.5, 0.4, 11.5, 12.0, -41.8, curtainMat, false);
    this._addBox(10.0, 2.4, 2.2, 0, 20.2, -41.2, acMat, false);

    // Squad Photo Poster ("306 · ikun之家") on South Wall
    const texLoader = new THREE.TextureLoader();
    const squadTex = texLoader.load('./assets/textures/dorm_squad.jpg');
    squadTex.colorSpace = THREE.SRGBColorSpace;
    this._addBox(18, 11.2, 0.3, 0, 12.5, 42.0, darkWoodMat, false);
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(16.8, 10.2), new THREE.MeshBasicMaterial({ map: squadTex }));
    poster.position.set(0, 12.5, 41.8);
    poster.rotation.y = Math.PI;
    this.group.add(poster);

    // 4 Giant Loft Beds (2nd-floor stairs tucked on the WALL side so aisle is completely open!)
    const bedSpots = [
      { x: -34, z: -24, side: 1, label: '西北床' },
      { x: -34, z: 20, side: 1, label: '西南床' },
      { x: 34, z: -24, side: -1, label: '东北床' },
      { x: 34, z: 20, side: -1, label: '东南床' },
    ];
    this.bedSpots = bedSpots;
    this.sniperCycleTimer = 30.0;
    for (const b of bedSpots) {
      // Desk Surface (y = 4.2m)
      this._addBox(11.5, 0.55, 13, b.x, 4.2, b.z, woodMat);
      for (const ox of [-5.3, 5.3]) {
        for (const oz of [-6.0, 6.0]) {
          this._addBox(0.42, 4.2, 0.42, b.x + ox, 2.1, b.z + oz, metalMat);
        }
      }
      // 4 slim upper posts
      for (const ox of [-5.3, 5.3]) {
        for (const oz of [-6.0, 6.0]) {
          this._addBox(0.36, 6.4, 0.36, b.x + ox, 7.4, b.z + oz, metalMat);
        }
      }

      // Upper Bunk Platform: inner/aisle half is FULL LENGTH, wall-side half has stair opening!
      this._addBox(6.8, 0.55, 13, b.x + b.side * 2.35, 9.0, b.z, metalMat);
      this._addBox(6.2, 0.65, 12.2, b.x + b.side * 2.35, 9.6, b.z, bedSheetMat);
      // Wall-side half split around stair opening
      this._addBox(4.7, 0.55, 6.4, b.x - b.side * 3.4, 9.0, b.z - 3.3, metalMat);

      // Half-hollow Top Guardrails on inner side
      const railX = b.x + b.side * 5.55;
      for (let rz = -5.5; rz <= 5.5; rz += 2.75) {
        this._addBox(0.22, 1.5, 0.22, railX, 10.0, b.z + rz, metalMat);
      }
      this._addBox(0.24, 0.22, 12.2, railX, 10.75, b.z, metalMat);

      // 1st-Floor Hollow Staircase
      const stair1X = b.x + b.side * 7.0;
      for (let step = 0; step < 9; step++) {
        const topY = (step + 1) * 0.48;
        this._addBox(2.1, 0.24, 0.95, stair1X, topY - 0.12, b.z + 3.6 - step * 0.85, metalMat);
      }
      this._addBox(3.4, 0.55, 2.6, b.x + b.side * 6.45, 4.2, b.z - 4.85, woodMat);

      // 2nd-Floor Hollow Staircase moved to WALL SIDE (-b.side)
      const stair2X = b.x - b.side * 3.4;
      for (let step = 0; step < 10; step++) {
        const topY = 4.475 + (step + 1) * 0.45;
        this._addBox(2.1, 0.22, 0.62, stair2X, topY - 0.11, b.z + 4.3 - step * 0.45, woodMat);
      }

      // Upper bunk tactical cover blocks so snipers/players on beds have cover!
      this._addBox(2.2, 1.35, 1.0, b.x + b.side * 2.2, 10.6, b.z + 2.8, coverMat, true);
      this._addBox(1.8, 1.15, 1.2, b.x + b.side * 0.5, 10.5, b.z - 4.4, woodMat, true);

      // Camo-Green Sniper Rifle spawn on upper bunk
      const sPos = new THREE.Vector3(b.x + b.side * 2.2, 10.45, b.z - 2.0);
      const sMesh = this._buildCamoSniperMesh();
      sMesh.position.copy(sPos);
      this.group.add(sMesh);
      this.snipers.push({ mesh: sMesh, pos: sPos, active: false, respawnTimer: 0, label: b.label });
    }

    // 2 High Sniper Watchtowers / Rooftop Jump Platforms (North & South Mid)
    const towerSpots = [
      { x: 0, z: -30, label: '北侧高台天台' },
      { x: 0, z: 30, label: '南侧高台天台' },
    ];
    for (const tw of towerSpots) {
      // Base pillars & mid-deck (y = 5.5) + top sniper rooftop (y = 11.5)
      for (const ox of [-3.2, 3.2]) {
        for (const oz of [-3.2, 3.2]) {
          this._addBox(0.55, 11.5, 0.55, tw.x + ox, 5.75, tw.z + oz, metalMat);
        }
      }
      this._addBox(7.6, 0.55, 7.6, tw.x, 5.5, tw.z, towerMat);
      this._addBox(7.2, 0.55, 7.2, tw.x, 11.5, tw.z, towerMat);
      // Half-height cover walls on rooftop
      this._addBox(7.2, 1.35, 0.35, tw.x, 12.45, tw.z + (tw.z < 0 ? 3.4 : -3.4), coverMat);

      // Sniper spawn on rooftop!
      const sPos = new THREE.Vector3(tw.x, 12.35, tw.z);
      const sMesh = this._buildCamoSniperMesh();
      sMesh.position.copy(sPos);
      this.group.add(sMesh);
      this.snipers.push({ mesh: sMesh, pos: sPos, active: false, respawnTimer: 0, label: tw.label });
    }
    this.refreshSnipers();

    // Tall Tactical Cover Buildings / Wardrobes / Bookshelves (more cover around beds & aisles!)
    const covers = [
      [3.6, 4.4, 7.2, -16, 2.2, -13, darkWoodMat],
      [3.6, 4.4, 7.2, 16, 2.2, 13, darkWoodMat],
      [7.2, 4.0, 3.2, -18, 2.0, 14, coverMat],
      [7.2, 4.0, 3.2, 18, 2.0, -14, coverMat],
      [4.5, 5.2, 4.5, -18, 2.6, 0, towerMat],
      [4.5, 5.2, 4.5, 18, 2.6, 0, towerMat],
      [8.0, 3.6, 2.4, 0, 1.8, -16, coverMat],
      [8.0, 3.6, 2.4, 0, 1.8, 16, coverMat],
      // Extra cover around the 4 loft beds
      [2.6, 3.4, 4.8, -24.5, 1.7, -24, darkWoodMat],
      [2.6, 3.4, 4.8, -24.5, 1.7, 20, darkWoodMat],
      [2.6, 3.4, 4.8, 24.5, 1.7, -24, darkWoodMat],
      [2.6, 3.4, 4.8, 24.5, 1.7, 20, darkWoodMat],
      [5.5, 3.0, 2.2, -34, 1.5, -5, coverMat],
      [5.5, 3.0, 2.2, 34, 1.5, 5, coverMat],
    ];
    for (const [w, h, d, x, y, z, m] of covers) {
      this._addBox(w, h, d, x, y, z, m, true);
    }

    // Giant Central Dorm Table + 4 Stools
    this._addBox(11, 0.7, 7, 0, 4.0, 0, woodMat);
    this._addBox(1.2, 4.0, 5.5, -4.2, 2.0, 0, metalMat);
    this._addBox(1.2, 4.0, 5.5, 4.2, 2.0, 0, metalMat);
    for (const [sx, sz] of [[-7.2, 0], [7.2, 0], [0, -5.2], [0, 5.2]]) {
      this._addBox(2.4, 2.3, 2.4, sx, 1.15, sz, darkWoodMat);
    }

    // Giant Water Dispenser (pulled away from East wall so gap behind it is 3m+ walkable, jug is SOLID!)
    this._addBox(3.4, 6.5, 3.4, 46.5, 3.25, -1.5, acMat, true);
    const jugMat = new THREE.MeshStandardMaterial({ color: 0x44b8ff, transparent: true, opacity: 0.75, roughness: 0.2 });
    const jug = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.8, 16), jugMat);
    jug.position.set(46.5, 7.9, -1.5);
    jug.castShadow = true;
    jug.receiveShadow = true;
    this.group.add(jug);
    jug.updateMatrixWorld();
    this.colliders.push(new THREE.Box3().setFromObject(jug));
    this.rayMeshes.push(jug);

    // Jump Pads (launch up to towers & upper bunks!)
    const padCoords = [
      new THREE.Vector3(-8, 0.15, -28),
      new THREE.Vector3(8, 0.15, 28),
      new THREE.Vector3(-24, 0.15, 0),
      new THREE.Vector3(24, 0.15, 0),
    ];
    for (const pos of padCoords) {
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(1.5, 1.7, 0.25, 20),
        new THREE.MeshBasicMaterial({ color: 0x2eff9c })
      );
      pad.position.copy(pos);
      this.group.add(pad);
      this.jumpPads.push({ mesh: pad, pos: pos.clone(), power: 28.5 });
    }

    // Giant Ceiling Fan
    this.fanGroup = new THREE.Group();
    this.fanGroup.position.set(0, 26.2, 0);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(14, 0.22, 1.8), acMat);
      blade.rotation.y = (i * Math.PI * 2) / 3;
      this.fanGroup.add(blade);
    }
    this.group.add(this.fanGroup);

    // Random Health Packs
    for (let i = 0; i < 6; i++) {
      const mk = new THREE.Group();
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.65, 0.9),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x18e060, emissiveIntensity: 0.7 })
      );
      const cross1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.7, 0.2), new THREE.MeshBasicMaterial({ color: 0x18ff66 }));
      const cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.55), new THREE.MeshBasicMaterial({ color: 0x18ff66 }));
      mk.add(box, cross1, cross2);
      const pos = this._randomOpenFloorPos();
      mk.position.copy(pos);
      this.group.add(mk);
      this.medkits.push({ mesh: mk, pos, active: true, respawnTimer: 0 });
    }

    // Grenade Supply Pickups (hidden in lobby!)
    const pickupCoords = [
      new THREE.Vector3(0, 4.8, 0),
      new THREE.Vector3(-12, 0.6, 0),
      new THREE.Vector3(12, 0.6, 0),
      new THREE.Vector3(0, 0.6, -21),
      new THREE.Vector3(0, 0.6, 21),
    ];
    for (const pos of pickupCoords) {
      const g = new THREE.Group();
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.95, 0.95),
        new THREE.MeshStandardMaterial({ color: 0x1d2b1e, emissive: 0xff7722, emissiveIntensity: 1.6, roughness: 0.3 })
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.85, 0.07, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xff9a2e })
      );
      ring.rotation.x = Math.PI / 2;
      g.add(box, ring);
      g.position.copy(pos);
      this.group.add(g);
      this.pickups.push({ mesh: g, pos: pos.clone(), active: true, respawnTimer: 0 });
    }

    // Special Weapon Pickups (6 slots so un-picked weapons stay until picked up; 1 random type every 30s)
    this.weaponCycleTimer = 30.0;
    for (let i = 0; i < 6; i++) {
      const container = new THREE.Group();
      const subMeshes = {
        rpg: this._buildSpecialWeaponMesh('rpg'),
        shotgun: this._buildSpecialWeaponMesh('shotgun'),
        gatling: this._buildSpecialWeaponMesh('gatling'),
      };
      container.add(subMeshes.rpg, subMeshes.shotgun, subMeshes.gatling);
      container.visible = false;
      this.group.add(container);
      this.weaponPickups.push({ kind: 'rpg', ammo: null, mesh: container, subMeshes, pos: new THREE.Vector3(0, 0.8, 0), active: false });
    }

    // Drivable & Attackable Vehicles (hidden at start, 1 random vehicle every 60s, HP = 10x player!)
    this.vehicleCycleTimer = 60.0;
    const vehDefs = [
      { id: 'veh_tank', kind: 'tank', label: '重型坦克' },
      { id: 'veh_jet', kind: 'jet', label: '武装战机' },
      { id: 'veh_apc', kind: 'apc', label: '突击装甲车' },
    ];
    for (const vd of vehDefs) {
      const mesh = this.buildVehicleMesh(vd.kind);
      mesh.visible = false;
      this.group.add(mesh);
      const vhObj = {
        id: vd.id,
        kind: vd.kind,
        label: vd.label,
        mesh,
        pos: new THREE.Vector3(0, 0, 0),
        yaw: 0,
        hp: 1000,
        maxHp: 1000,
        active: false,
        occupiedBy: null,
        hpSprite: null,
        lastHpDrawn: -1,
      };
      this.updateVehicleHpBar(vhObj);
      this.vehicles.push(vhObj);
    }
  }

  updateVehicleHpBar(vh) {
    if (!vh || Math.ceil(vh.hp) === vh.lastHpDrawn) return;
    vh.lastHpDrawn = Math.ceil(vh.hp);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(8, 14, 28, 0.82)';
    ctx.beginPath();
    ctx.roundRect(6, 6, 244, 52, 12);
    ctx.fill();
    ctx.strokeStyle = '#ff9a2e';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${vh.label} ${Math.ceil(vh.hp)}/${vh.maxHp}`, 128, 28);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(24, 38, 208, 11);
    const pct = Math.max(0, Math.min(1, vh.hp / Math.max(1, vh.maxHp)));
    ctx.fillStyle = pct > 0.5 ? '#2eff9c' : pct > 0.25 ? '#ffd447' : '#ff3b5c';
    ctx.fillRect(24, 38, 208 * pct, 11);

    if (vh.hpSprite) {
      if (vh.hpSprite.material.map) vh.hpSprite.material.map.dispose();
      vh.hpSprite.material.map = new THREE.CanvasTexture(c);
      vh.hpSprite.material.needsUpdate = true;
    } else {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: true }));
      sp.scale.set(3.2, 0.8, 1);
      sp.position.set(0, 3.6, 0);
      vh.mesh.add(sp);
      vh.hpSprite = sp;
    }
  }

  _randomOpenFloorPos(yVal = 0.65, clearance = 2.5) {
    for (let t = 0; t < 60; t++) {
      const x = (Math.random() - 0.5) * 86;
      const z = (Math.random() - 0.5) * 70;
      if (Math.abs(x) < 11 && Math.abs(z) < 8) continue;
      let blocked = false;
      for (const box of this.colliders) {
        if (x + clearance > box.min.x && x - clearance < box.max.x && z + clearance > box.min.z && z - clearance < box.max.z && box.min.y < 5.0) {
          blocked = true;
          break;
        }
      }
      if (!blocked) return new THREE.Vector3(x, yVal, z);
    }
    return new THREE.Vector3(0, yVal, 23);
  }

  _randomWeaponPos() {
    const r = Math.random();
    if (r < 0.25 && this.bedSpots?.length) {
      const b = this.bedSpots[Math.floor(Math.random() * this.bedSpots.length)];
      return new THREE.Vector3(b.x + b.side * 2.0, 10.4, b.z + (Math.random() - 0.5) * 6);
    }
    if (r < 0.4) {
      const tz = Math.random() < 0.5 ? -30 : 30;
      return new THREE.Vector3((Math.random() - 0.5) * 3, 12.4, tz + (Math.random() - 0.5) * 3);
    }
    if (r < 0.5) {
      return new THREE.Vector3((Math.random() - 0.5) * 7, 4.9, (Math.random() - 0.5) * 4);
    }
    return this._randomOpenFloorPos(0.85, 1.5);
  }

  resetMatchSpawns(modeMaxHp = 100) {
    this.sniperCycleTimer = 30.0;
    this.weaponCycleTimer = 30.0;
    this.vehicleCycleTimer = 60.0;
    this.refreshSnipers();
    for (const wp of this.weaponPickups) {
      wp.active = false;
      wp.ammo = null;
      wp.mesh.visible = false;
    }
    for (const vh of this.vehicles) {
      vh.active = false;
      vh.occupiedBy = null;
      vh.hp = modeMaxHp * 10;
      vh.maxHp = modeMaxHp * 10;
      vh.lastHpDrawn = -1;
      this.updateVehicleHpBar(vh);
      vh.mesh.visible = false;
    }
  }

  setWeaponSlotKind(wp, kind, customAmmo = null) {
    wp.kind = kind;
    wp.ammo = customAmmo;
    for (const [k, sm] of Object.entries(wp.subMeshes)) sm.visible = (k === kind);
  }

  refreshWeapons() {
    this.weaponCycleTimer = 30.0;
    const kinds = ['rpg', 'shotgun', 'gatling'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const targetCount = Math.random() < 0.5 ? 1 : 2;
    let spawned = 0;
    for (const wp of this.weaponPickups) {
      if (wp.active) continue; // Preserve un-picked weapons!
      if (spawned >= targetCount) break;
      this.setWeaponSlotKind(wp, kind, null);
      wp.pos.copy(this._randomWeaponPos());
      wp.mesh.position.copy(wp.pos);
      wp.active = true;
      wp.mesh.visible = true;
      spawned++;
    }
    if (spawned === 0) return null;
    const label = kind === 'rpg' ? '🚀 高爆火箭筒' : kind === 'shotgun' ? '💥 重型散弹枪' : '🔥 加特林机枪';
    return { kind, label, count: spawned };
  }

  refreshVehicles(modeMaxHp = 100) {
    this.vehicleCycleTimer = 60.0;
    // Preserve active/un-destroyed vehicles until picked up/destroyed or match ends!
    const candidates = this.vehicles.filter((v) => !v.active && !v.occupiedBy);
    if (candidates.length === 0) return null;
    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    picked.maxHp = modeMaxHp * 10;
    picked.hp = picked.maxHp;
    picked.lastHpDrawn = -1;
    this.updateVehicleHpBar(picked);
    // Open aisle spots guaranteed clear of obstacles
    const openCandidates = [
      new THREE.Vector3(-12, 0, -24),
      new THREE.Vector3(12, 0, 24),
      new THREE.Vector3(-26, 0, -10),
      new THREE.Vector3(26, 0, 10),
      this._randomOpenFloorPos(0.0, 4.2),
    ];
    let spawnPos = openCandidates[Math.floor(Math.random() * openCandidates.length)];
    // Check not overlapping other active vehicles
    for (let t = 0; t < 10; t++) {
      const cand = t === 0 ? spawnPos : this._randomOpenFloorPos(0.0, 4.2);
      const overlap = this.vehicles.some((v) => v.active && v.pos.distanceTo(cand) < 6.0);
      if (!overlap) { spawnPos = cand; break; }
    }
    picked.pos.copy(spawnPos);
    picked.yaw = Math.random() * Math.PI * 2;
    picked.mesh.position.copy(picked.pos);
    picked.mesh.rotation.set(0, picked.yaw, 0);
    picked.active = true;
    picked.mesh.visible = true;
    return picked.label;
  }

  setLobbyMode(inLobby) {
    for (const pk of this.pickups) pk.mesh.visible = !inLobby && pk.active;
    for (const sn of this.snipers) sn.mesh.visible = !inLobby && sn.active;
    for (const wp of this.weaponPickups) wp.mesh.visible = !inLobby && wp.active;
    for (const mk of this.medkits) mk.mesh.visible = !inLobby && mk.active;
    for (const vh of this.vehicles) vh.mesh.visible = !inLobby && vh.active;
  }

  setPickupsVisible(visible) {
    for (const pk of this.pickups) pk.mesh.visible = visible && pk.active;
  }

  refreshSnipers() {
    this.sniperCycleTimer = 30.0;
    for (const sn of this.snipers) {
      sn.active = false;
      sn.mesh.visible = false;
    }
    const indices = this.snipers.map((_, i) => i).sort(() => Math.random() - 0.5);
    const count = Math.min(this.snipers.length, 2 + (Math.random() < 0.5 ? 1 : 0));
    const labels = [];
    for (let i = 0; i < count; i++) {
      const sn = this.snipers[indices[i]];
      if (sn) {
        sn.active = true;
        sn.mesh.visible = true;
        labels.push(sn.label);
      }
    }
    return labels;
  }

  update(dt, time, pickupsEnabled, inLobby = false, modeMaxHp = 100) {
    if (this.fanGroup) this.fanGroup.rotation.y += dt * 2.2;
    if (inLobby) {
      this.setLobbyMode(true);
      return null;
    }

    let sniperRefreshed = null;
    this.sniperCycleTimer -= dt;
    if (this.sniperCycleTimer <= 0) {
      sniperRefreshed = this.refreshSnipers();
    }
    for (const sn of this.snipers) {
      if (sn.active) {
        sn.mesh.visible = true;
        sn.mesh.rotation.y += dt * 1.4;
        sn.mesh.position.y = sn.pos.y + Math.sin(time * 2.8 + sn.pos.x) * 0.14;
      }
    }

    let weaponRefreshed = null;
    this.weaponCycleTimer -= dt;
    if (this.weaponCycleTimer <= 0) {
      weaponRefreshed = this.refreshWeapons();
    }
    for (const wp of this.weaponPickups) {
      if (wp.active) {
        wp.mesh.visible = true;
        wp.mesh.rotation.y += dt * 1.5;
        wp.mesh.position.y = wp.pos.y + Math.sin(time * 2.6 + wp.pos.z) * 0.14;
      } else {
        wp.mesh.visible = false;
      }
    }

    let vehicleRefreshed = null;
    this.vehicleCycleTimer -= dt;
    if (this.vehicleCycleTimer <= 0) {
      vehicleRefreshed = this.refreshVehicles(modeMaxHp);
    }
    for (const vh of this.vehicles) {
      vh.mesh.visible = vh.active;
    }

    for (const mk of this.medkits) {
      if (!mk.active) {
        mk.respawnTimer -= dt;
        if (mk.respawnTimer <= 0) {
          mk.active = true;
          mk.pos.copy(this._randomOpenFloorPos());
          mk.mesh.position.copy(mk.pos);
          mk.mesh.visible = true;
        }
      } else {
        mk.mesh.visible = true;
        mk.mesh.rotation.y += dt * 1.6;
        mk.mesh.position.y = mk.pos.y + Math.sin(time * 3.2 + mk.pos.x) * 0.14;
      }
    }

    for (const pk of this.pickups) {
      if (!pickupsEnabled) { pk.mesh.visible = false; continue; }
      if (!pk.active) {
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) { pk.active = true; pk.mesh.visible = true; }
      } else {
        pk.mesh.visible = true;
        pk.mesh.rotation.y += dt * 1.8;
        pk.mesh.position.y = pk.pos.y + Math.sin(time * 3 + pk.pos.x) * 0.16;
      }
    }

    if (sniperRefreshed || weaponRefreshed || vehicleRefreshed) {
      return { sniperRefreshed, weaponRefreshed, vehicleRefreshed };
    }
    return null;
  }
}
