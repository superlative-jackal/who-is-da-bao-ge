import * as THREE from 'three';

export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.particles = [];
    this.domLayer = document.getElementById('floating-numbers');

    this._unitCyl = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    this._unitRing = new THREE.RingGeometry(0.75, 1.0, 32);
    this._unitSphere = new THREE.SphereGeometry(1, 16, 12);
    this._unitBox = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  }

  clear() {
    for (const it of this.items) {
      this.scene.remove(it.mesh);
    }
    this.items.length = 0;
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
    }
    this.particles.length = 0;
    if (this.domLayer) this.domLayer.innerHTML = '';
  }

  addTracer(start, end, colorInt, radius = 0.032, life = 0.11) {
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 0.05) return;

    const mat = new THREE.MeshBasicMaterial({
      color: colorInt,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this._unitCyl, mat);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.scale.set(radius, len, radius);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.scene.add(mesh);

    this.items.push({ mesh, life, maxLife: life, type: 'fade' });
  }

  addFlyingTracer(start, end, colorInt) {
    const dir = new THREE.Vector3().subVectors(end, start);
    const totalLen = dir.length();
    if (totalLen < 0.1) return;
    dir.normalize();

    const boltLen = Math.min(5.5, totalLen * 0.65);
    const group = new THREE.Group();

    const outer = new THREE.Mesh(
      this._unitCyl,
      new THREE.MeshBasicMaterial({
        color: colorInt,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    outer.scale.set(0.058, boltLen, 0.058);

    const core = new THREE.Mesh(
      this._unitCyl,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    core.scale.set(0.022, boltLen * 0.92, 0.022);

    group.add(outer, core);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    group.position.copy(start).addScaledVector(dir, boltLen * 0.5);
    this.scene.add(group);

    const speed = 115;
    const life = Math.max(0.08, Math.min(0.48, totalLen / speed));
    this.items.push({ mesh: group, vel: dir.multiplyScalar(speed), life, maxLife: life, type: 'fly' });
  }

  addSwordSlashArc(pos, yaw, isVertical, colorInt) {
    const group = new THREE.Group();
    const outerGeo = new THREE.RingGeometry(1.4, 3.25, 28, 1, -Math.PI * 0.46, Math.PI * 0.92);
    const outerMat = new THREE.MeshBasicMaterial({
      color: colorInt,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerGeo = new THREE.RingGeometry(1.75, 2.75, 28, 1, -Math.PI * 0.42, Math.PI * 0.84);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, innerMat));
    group.position.copy(pos);
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    group.position.addScaledVector(fwd, 1.2);
    group.rotation.order = 'YXZ';
    group.rotation.y = yaw + Math.PI * 0.5;
    if (isVertical) {
      group.rotation.x = 0;
      group.rotation.z = 0;
    } else {
      group.rotation.x = Math.PI / 2;
      group.rotation.y = yaw + Math.PI * 0.5;
    }
    this.scene.add(group);
    this.items.push({ mesh: group, vel: fwd.multiplyScalar(11.0), life: 0.36, maxLife: 0.36, type: 'slash' });
  }

  addShockwave(pos, colorInt, maxRadius = 8, life = 0.45) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorInt,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this._unitRing, mat);
    mesh.position.copy(pos);
    mesh.position.y += 0.08;
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.setScalar(0.5);
    this.scene.add(mesh);

    this.items.push({ mesh, life, maxLife: life, maxRadius, type: 'ring' });
  }

  addOrbitalBeam(pos, colorInt = 0x2eff9c) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorInt,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.2, 48, 24, 1, true), mat);
    mesh.position.set(pos.x, pos.y + 24, pos.z);
    this.scene.add(mesh);
    this.items.push({ mesh, life: 0.95, maxLife: 0.95, type: 'beam' });

    this.addShockwave(pos, colorInt, 13, 0.65);
    this.addShockwave(pos, 0xffffff, 8, 0.42);
    this.spawnBurst(pos.clone().add(new THREE.Vector3(0, 1, 0)), colorInt, 36, 15);
  }

  addHugeExplosion(pos, colorInt = 0xff6b1a, radius = 8.5) {
    // Inner white-hot flash sphere (scaled within damage radius)
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Mesh(this._unitSphere, coreMat);
    core.position.copy(pos);
    core.scale.setScalar(0.5);
    this.scene.add(core);
    this.items.push({ mesh: core, life: 0.28, maxLife: 0.28, maxRadius: radius * 0.42, type: 'fireball' });

    // Outer fireball sphere (stays within damage radius)
    const outerMat = new THREE.MeshBasicMaterial({
      color: colorInt,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outer = new THREE.Mesh(this._unitSphere, outerMat);
    outer.position.copy(pos);
    outer.scale.setScalar(0.7);
    this.scene.add(outer);
    this.items.push({ mesh: outer, life: 0.42, maxLife: 0.42, maxRadius: radius * 0.78, type: 'fireball' });

    // 2 shockwave rings matching exact damage boundary
    this.addShockwave(pos, 0xffffff, radius * 0.65, 0.30);
    this.addShockwave(pos, colorInt, radius, 0.44);

    // Compact debris & spark burst within damage radius
    this.spawnBurst(pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 0xffaa22, 16, 10);
    this.spawnBurst(pos.clone().add(new THREE.Vector3(0, 0.5, 0)), colorInt, 12, 7.5);
  }

  addMegaCannonExplosion(pos, colorInt = 0xff6b1a, radius = 9.5) {
    this.addHugeExplosion(pos, colorInt, radius);
    this.addShockwave(pos, 0xffd447, radius * 1.35, 0.62);
    this.addShockwave(pos, 0xff3b1f, radius * 1.05, 0.50);
    this.spawnBurst(pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xffdd55, 28, 16);
    this.spawnBurst(pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x2a2a2a, 18, 9);
  }

  addCryoDome(pos, radius = 6.5, duration = 7.0) {
    const geo = new THREE.IcosahedronGeometry(radius, 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x2de2ff,
      wireframe: true,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.items.push({ mesh, life: duration, maxLife: duration, type: 'dome' });
    return mesh;
  }

  spawnBurst(pos, colorInt, count = 14, speed = 8) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorInt,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this._unitBox, mat);
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.4 + 0.2,
        (Math.random() - 0.5) * 2
      ).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      this.scene.add(mesh);
      this.particles.push({ mesh, vel, life: 0.35 + Math.random() * 0.25, maxLife: 0.6 });
    }
  }

  spawnFloatingDamage(worldPos, amount, isCrit, camera) {
    if (!this.domLayer) return;
    const p = worldPos.clone().project(camera);
    if (p.z > 1) return;
    const x = (p.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 18;
    const y = (-p.y * 0.5 + 0.5) * window.innerHeight - 10;

    const el = document.createElement('div');
    el.className = isCrit ? 'dmg-num crit' : 'dmg-num';
    el.textContent = isCrit ? `${Math.round(amount)}!` : `${Math.round(amount)}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.domLayer.appendChild(el);
    setTimeout(() => el.remove(), 750);
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      if (it.life <= 0) {
        this.scene.remove(it.mesh);
        if (it.mesh.material) it.mesh.material.dispose();
        else it.mesh.traverse((c) => { if (c.material) c.material.dispose(); });
        this.items.splice(i, 1);
        continue;
      }
      const t = 1 - it.life / it.maxLife;
      if (it.type === 'fade') {
        it.mesh.material.opacity = 1 - t;
      } else if (it.type === 'fly') {
        it.mesh.position.addScaledVector(it.vel, dt);
        const op = Math.max(0.2, 1 - t * 0.5);
        if (it.mesh.material) it.mesh.material.opacity = op;
        else it.mesh.traverse((c) => { if (c.material) c.material.opacity = op; });
      } else if (it.type === 'slash') {
        it.mesh.position.addScaledVector(it.vel, dt);
        it.mesh.scale.setScalar(1 + t * 0.65);
        const op = 1 - t;
        if (it.mesh.material) it.mesh.material.opacity = op;
        else it.mesh.traverse((c) => { if (c.material) c.material.opacity = op; });
      } else if (it.type === 'ring') {
        const s = 0.5 + it.maxRadius * t;
        it.mesh.scale.setScalar(s);
        it.mesh.material.opacity = (1 - t) * 0.9;
      } else if (it.type === 'fireball') {
        const s = 0.8 + it.maxRadius * Math.sin(t * Math.PI * 0.5);
        it.mesh.scale.setScalar(s);
        it.mesh.material.opacity = (1 - t) * 0.92;
      } else if (it.type === 'beam') {
        const s = 1 - t * 0.7;
        it.mesh.scale.set(s, 1, s);
        it.mesh.rotation.y += dt * 6;
        it.mesh.material.opacity = 1 - t;
      } else if (it.type === 'dome') {
        it.mesh.rotation.y += dt * 0.45;
        it.mesh.material.opacity = Math.min(0.45, it.life * 0.35);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 18 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 8;
      p.mesh.rotation.y += dt * 8;
      p.mesh.scale.setScalar(Math.max(0.05, p.life / p.maxLife));
    }
  }
}
