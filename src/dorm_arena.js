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

  build() {
    const floorMat = new THREE.MeshStandardMaterial({ map: this._makeTileTexture(), roughness: 0.65, metalness: 0.08 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.85 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x9c6b3f, roughness: 0.72 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3c22, roughness: 0.75 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x262d3a, roughness: 0.4, metalness: 0.65 });
    const bedSheetMat = new THREE.MeshStandardMaterial({ color: 0x7da4d4, roughness: 0.85 });
    const curtainMat = new THREE.MeshStandardMaterial({ color: 0x2d6bc4, roughness: 0.7, side: THREE.DoubleSide });
    const acMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.35 });

    // Giant 4-Person Dorm Room: 68m wide x 58m deep x 22m tall!
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(68, 58), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    this.rayMeshes.push(floor);

    // Ceiling
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(68, 58), wallMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 22;
    this.group.add(ceil);

    // Perimeter Walls
    this._addBox(68, 22, 1.5, 0, 11, 29, wallMat);
    this._addBox(1.5, 22, 58, -34, 11, 0, wallMat);
    this._addBox(1.5, 22, 58, 34, 11, 0, wallMat);
    // North Balcony Window Wall
    this._addBox(22, 22, 1.5, -23, 11, -29, wallMat);
    this._addBox(22, 22, 1.5, 23, 11, -29, wallMat);
    this._addBox(24, 5, 1.5, 0, 2.5, -29, wallMat);
    this._addBox(24, 4, 1.5, 0, 20, -29, wallMat);

    // Blue Dorm Curtains flanking balcony window
    this._addBox(5.5, 13.5, 0.4, -9.5, 11.5, -27.8, curtainMat, false);
    this._addBox(5.5, 13.5, 0.4, 9.5, 11.5, -27.8, curtainMat, false);

    // Giant AC Unit above window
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

    // 4 Giant Loft Beds ("上床下桌") in the 4 corners!
    const bedSpots = [
      { x: -24, z: -17, side: 1 },
      { x: -24, z: 14, side: 1 },
      { x: 24, z: -17, side: -1 },
      { x: 24, z: 14, side: -1 },
    ];
    for (const b of bedSpots) {
      // Giant Desk Surface (y = 4.2m!)
      this._addBox(12, 0.6, 13, b.x, 4.2, b.z, woodMat);
      // Giant Wardrobe Locker beside desk
      this._addBox(5.5, 9.2, 5.5, b.x - b.side * 3.2, 4.6, b.z - 4.2, woodMat);
      // Desk Back Panel
      this._addBox(0.5, 4.2, 13, b.x - b.side * 5.8, 2.1, b.z, darkWoodMat);
      // 4 Steel Corner Posts up to Upper Bunk (y = 9.2m)
      for (const ox of [-5.6, 5.6]) {
        for (const oz of [-6.0, 6.0]) {
          this._addBox(0.5, 11.5, 0.5, b.x + ox, 5.75, b.z + oz, metalMat);
        }
      }
      // Upper Bunk Bed Platform (y = 9.0m) + Mattress + Guardrail
      this._addBox(12, 0.6, 13, b.x, 9.0, b.z, metalMat);
      this._addBox(11.2, 0.8, 12.2, b.x, 9.7, b.z, bedSheetMat);
      this._addBox(0.3, 1.6, 10, b.x + b.side * 5.8, 10.2, b.z, metalMat);
      // Giant Books on desk
      this._addBox(1.8, 1.4, 2.2, b.x + b.side * 2.5, 5.2, b.z + 3.5, bedSheetMat);

      // Walkable Staircase from Floor (y=0) -> Desk (y=4.2) -> Upper Bunk (y=9.0)
      const stairX = b.x + b.side * 7.2;
      for (let step = 0; step < 9; step++) {
        const sh = (step + 1) * 0.48;
        const sz = b.z + 6.5 - step * 1.1;
        this._addBox(2.2, sh, 1.2, stairX, sh / 2, sz, metalMat);
      }
      // Second flight from Desk (y=4.2) to Upper Bunk (y=9.0)
      const stair2X = b.x + b.side * 4.5;
      for (let step = 0; step < 9; step++) {
        const sh = 4.2 + (step + 1) * 0.54;
        const sz = b.z - 5.2 + step * 1.05;
        this._addBox(1.8, sh - 4.2, 1.15, stair2X, 4.2 + (sh - 4.2) / 2, sz, woodMat);
      }
    }

    // Giant Central Dorm Table + 4 Stools (great central cover!)
    this._addBox(11, 0.7, 7, 0, 4.0, 0, woodMat);
    this._addBox(1.2, 4.0, 5.5, -4.2, 2.0, 0, metalMat);
    this._addBox(1.2, 4.0, 5.5, 4.2, 2.0, 0, metalMat);
    for (const [sx, sz] of [[-7.2, 0], [7.2, 0], [0, -5.2], [0, 5.2]]) {
      this._addBox(2.4, 2.3, 2.4, sx, 1.15, sz, darkWoodMat);
    }

    // Giant Water Dispenser (饮水机) on East Wall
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
      const cross1 = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.7, 0.2),
        new THREE.MeshBasicMaterial({ color: 0x18ff66 })
      );
      const cross2 = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.7, 0.55),
        new THREE.MeshBasicMaterial({ color: 0x18ff66 })
      );
      mk.add(box, cross1, cross2);
      const pos = this._randomOpenFloorPos();
      mk.position.copy(pos);
      this.group.add(mk);
      this.medkits.push({ mesh: mk, pos, active: true, respawnTimer: 0 });
    }

    // Grenade Supply Pickups (for Limited Grenade Mode!)
    const pickupCoords = [
      new THREE.Vector3(0, 4.8, 0),       // On giant center table
      new THREE.Vector3(-11, 0.6, 0),
      new THREE.Vector3(11, 0.6, 0),
      new THREE.Vector3(0, 0.6, -15),
      new THREE.Vector3(0, 0.6, 15),
      new THREE.Vector3(-24, 5.0, -17),   // On giant desk
      new THREE.Vector3(24, 5.0, 14),     // On giant desk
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
    for (const pk of this.pickups) {
      pk.mesh.visible = visible && pk.active;
    }
  }

  update(dt, time, pickupsEnabled) {
    if (this.fanGroup) this.fanGroup.rotation.y += dt * 2.2;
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
      if (!pickupsEnabled) {
        pk.mesh.visible = false;
        continue;
      }
      if (!pk.active) {
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) {
          pk.active = true;
          pk.mesh.visible = true;
        }
      } else {
        pk.mesh.visible = true;
        pk.mesh.rotation.y += dt * 1.8;
        pk.mesh.position.y = pk.pos.y + Math.sin(time * 3 + pk.pos.x) * 0.16;
      }
    }
  }
}
