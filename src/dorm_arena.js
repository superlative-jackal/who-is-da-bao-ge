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
    this.fanGroup = null;

    // 4 spawn points: East, South, West, North (东、南、西、北)
    this.spawnPoints = [
      new THREE.Vector3(28, 0.2, 0),
      new THREE.Vector3(0, 0.2, 24),
      new THREE.Vector3(-28, 0.2, 0),
      new THREE.Vector3(0, 0.2, -24),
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
    tex.repeat.set(14, 12);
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

  build() {
    const floorMat = new THREE.MeshStandardMaterial({ map: this._makeTileTexture(), roughness: 0.65, metalness: 0.08 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.85 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x9c6b3f, roughness: 0.72 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3c22, roughness: 0.75 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x262d3a, roughness: 0.4, metalness: 0.65 });
    const bedSheetMat = new THREE.MeshStandardMaterial({ color: 0x7da4d4, roughness: 0.85 });
    const curtainMat = new THREE.MeshStandardMaterial({ color: 0x2d6bc4, roughness: 0.7, side: THREE.DoubleSide });
    const acMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.35 });

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(68, 58), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    this.rayMeshes.push(floor);

    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(68, 58), wallMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 22;
    this.group.add(ceil);

    // Perimeter Walls
    this._addBox(68, 22, 1.5, 0, 11, 29, wallMat);
    this._addBox(1.5, 22, 58, -34, 11, 0, wallMat);
    this._addBox(1.5, 22, 58, 34, 11, 0, wallMat);
    this._addBox(22, 22, 1.5, -23, 11, -29, wallMat);
    this._addBox(22, 22, 1.5, 23, 11, -29, wallMat);
    this._addBox(24, 5, 1.5, 0, 2.5, -29, wallMat);
    this._addBox(24, 4, 1.5, 0, 20, -29, wallMat);

    // Blue Dorm Curtains & Giant AC
    this._addBox(5.5, 13.5, 0.4, -9.5, 11.5, -27.8, curtainMat, false);
    this._addBox(5.5, 13.5, 0.4, 9.5, 11.5, -27.8, curtainMat, false);
    this._addBox(8.5, 2.4, 2.2, 0, 18.2, -27.2, acMat, false);

    // Squad Photo Poster ("306 · ikun之家") on South Wall
    const texLoader = new THREE.TextureLoader();
    const squadTex = texLoader.load('./assets/textures/dorm_squad.jpg');
    squadTex.colorSpace = THREE.SRGBColorSpace;
    this._addBox(15, 9.5, 0.3, 0, 10.5, 28.0, darkWoodMat, false);
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(14, 8.6), new THREE.MeshBasicMaterial({ map: squadTex }));
    poster.position.set(0, 10.5, 27.8);
    poster.rotation.y = Math.PI;
    this.group.add(poster);

    // 4 Redesigned Giant Loft Beds:
    // - No giant blocking pillar
    // - Hollow stairs (walkable underneath!)
    // - Inner 2nd-floor stairs with opening cut in upper bunk deck
    // - Open wall-side gap for shooting down from top bunk
    // - Half-hollow railings on upper bunk
    const bedSpots = [
      { x: -21.5, z: -17, side: 1, label: '西北床' },
      { x: -21.5, z: 14, side: 1, label: '西南床' },
      { x: 21.5, z: -17, side: -1, label: '东北床' },
      { x: 21.5, z: 14, side: -1, label: '东南床' },
    ];
    this.bedSpots = bedSpots;
    this.sniperCycleTimer = 30.0;
    for (const b of bedSpots) {
      // Desk Surface (y = 4.2m, top = 4.475m), supported by 4 slim corner legs (open underneath & wall-side!)
      this._addBox(11.5, 0.55, 13, b.x, 4.2, b.z, woodMat);
      for (const ox of [-5.3, 5.3]) {
        for (const oz of [-6.0, 6.0]) {
          this._addBox(0.42, 4.2, 0.42, b.x + ox, 2.1, b.z + oz, metalMat);
        }
      }

      // 4 slim upper posts (y = 4.2 to 10.5)
      for (const ox of [-5.3, 5.3]) {
        for (const oz of [-6.0, 6.0]) {
          this._addBox(0.36, 6.4, 0.36, b.x + ox, 7.4, b.z + oz, metalMat);
        }
      }

      // Upper Bunk Platform (y = 9.0m, top = 9.275m) WITH STAIR OPENING on inner side!
      // Outer half (always full length)
      this._addBox(6.8, 0.55, 13, b.x - b.side * 2.35, 9.0, b.z, metalMat);
      this._addBox(6.2, 0.65, 12.2, b.x - b.side * 2.35, 9.6, b.z, bedSheetMat);
      // Inner half: split around stair opening (z: -6.5 to -0.1 solid, -0.1 to +6.5 open for stairs!)
      this._addBox(4.7, 0.55, 6.4, b.x + b.side * 3.4, 9.0, b.z - 3.3, metalMat);

      // Half-hollow Top Guardrails (openings to shoot through!)
      const railX = b.x + b.side * 5.55;
      for (let rz = -5.5; rz <= 5.5; rz += 2.75) {
        this._addBox(0.22, 1.5, 0.22, railX, 10.0, b.z + rz, metalMat);
      }
      this._addBox(0.24, 0.22, 12.2, railX, 10.75, b.z, metalMat);

      // 1st-Floor Hollow Staircase (9 steps, floating treads, walkable space before & after!)
      const stair1X = b.x + b.side * 7.0;
      for (let step = 0; step < 9; step++) {
        const topY = (step + 1) * 0.48;
        const sy = topY - 0.12;
        const sz = b.z + 3.6 - step * 0.85;
        this._addBox(2.1, 0.24, 0.95, stair1X, sy, sz, metalMat);
      }
      // Top landing platform for 1st-floor stairs bridging smoothly onto the desk (y = 4.2, top = 4.475)
      this._addBox(3.4, 0.55, 2.6, b.x + b.side * 6.45, 4.2, b.z - 4.85, woodMat);

      // 2nd-Floor Hollow Staircase on INNER side (10 steps, walkable space before 1st & after last step!)
      const stair2X = b.x + b.side * 3.4;
      for (let step = 0; step < 10; step++) {
        const topY = 4.475 + (step + 1) * 0.45;
        const sy = topY - 0.11;
        const sz = b.z + 4.3 - step * 0.45;
        this._addBox(2.1, 0.22, 0.62, stair2X, sy, sz, woodMat);
      }

      // Camo-Green Sniper Rifle Easter Egg on top of each upper bunk!
      const sPos = new THREE.Vector3(b.x - b.side * 2.2, 10.45, b.z - 2.0);
      const sMesh = this._buildCamoSniperMesh();
      sMesh.position.copy(sPos);
      this.group.add(sMesh);
      this.snipers.push({ mesh: sMesh, pos: sPos, active: false, respawnTimer: 0, label: b.label });
    }
    this.refreshSnipers();

    // Giant Central Dorm Table + 4 Stools
    this._addBox(11, 0.7, 7, 0, 4.0, 0, woodMat);
    this._addBox(1.2, 4.0, 5.5, -4.2, 2.0, 0, metalMat);
    this._addBox(1.2, 4.0, 5.5, 4.2, 2.0, 0, metalMat);
    for (const [sx, sz] of [[-7.2, 0], [7.2, 0], [0, -5.2], [0, 5.2]]) {
      this._addBox(2.4, 2.3, 2.4, sx, 1.15, sz, darkWoodMat);
    }

    // Giant Water Dispenser
    this._addBox(3.4, 6.5, 3.4, 30.5, 3.25, -1.5, acMat);
    const jug = new THREE.Mesh(
      new THREE.CylinderGeometry(1.3, 1.3, 2.8, 16),
      new THREE.MeshStandardMaterial({ color: 0x44b8ff, transparent: true, opacity: 0.7, roughness: 0.2 })
    );
    jug.position.set(30.5, 7.9, -1.5);
    this.group.add(jug);

    // Giant Ceiling Fan
    this.fanGroup = new THREE.Group();
    this.fanGroup.position.set(0, 20.4, 0);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 1.4), acMat);
      blade.rotation.y = (i * Math.PI * 2) / 3;
      this.fanGroup.add(blade);
    }
    this.group.add(this.fanGroup);

    // Random Health Packs (active in ALL modes!)
    for (let i = 0; i < 4; i++) {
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

    // Grenade Supply Pickups (for Limited mode)
    const pickupCoords = [
      new THREE.Vector3(0, 4.8, 0),
      new THREE.Vector3(-11, 0.6, 0),
      new THREE.Vector3(11, 0.6, 0),
      new THREE.Vector3(0, 0.6, -15),
      new THREE.Vector3(0, 0.6, 15),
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
  }

  _randomOpenFloorPos() {
    for (let t = 0; t < 20; t++) {
      const x = (Math.random() - 0.5) * 44;
      const z = (Math.random() - 0.5) * 38;
      if (Math.abs(x) < 7 && Math.abs(z) < 5) continue;
      return new THREE.Vector3(x, 0.65, z);
    }
    return new THREE.Vector3(0, 0.65, 12);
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
    const indices = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    const count = Math.random() < 0.5 ? 1 : 2;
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

  update(dt, time, pickupsEnabled) {
    if (this.fanGroup) this.fanGroup.rotation.y += dt * 2.2;

    let sniperRefreshed = null;
    this.sniperCycleTimer -= dt;
    if (this.sniperCycleTimer <= 0) {
      sniperRefreshed = this.refreshSnipers();
    }
    for (const sn of this.snipers) {
      if (sn.active) {
        sn.mesh.rotation.y += dt * 1.4;
        sn.mesh.position.y = sn.pos.y + Math.sin(time * 2.8 + sn.pos.x) * 0.14;
      }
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
    return sniperRefreshed;
  }
}
