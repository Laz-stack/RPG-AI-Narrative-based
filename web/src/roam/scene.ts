/**
 * The stilt village in three.js: a greybox of walkways, houses on stilts,
 * the Tide's water rising under them, and glass markers for every thing the
 * player can walk up to. A high camera follows the hero.
 *
 * The scene knows nothing about the engine: it draws a Village and reports
 * where the hero stands. main.ts decides what that means.
 */
import * as THREE from 'three';
import { pathTo, slide, type Glass, type Spot, type Village } from './layout.js';

const GLASS: Record<Glass, number> = {
  amber: 0xc58a1f,
  cobalt: 0x2d52a6,
  ruby: 0x9b2536,
  violet: 0x7a5aa8,
  sea: 0x2a9a88,
  clear: 0x9fb3ad,
};
/** The story's own light in the world: candle-white, so amber stays on the lit act. */
const STORY_LIGHT = 0xf1e4c4;

export const KIND_GLASS = {
  story: 'clear',
  enemy: 'ruby',
  person: 'violet',
  lock: 'cobalt',
  chest: 'sea',
  road: 'cobalt',
  rest: 'clear',
} as const satisfies Record<Spot<unknown>['kind'], Glass>;

const SPEED = 5.2; // walk units per second
const CAMERA_OFFSET = new THREE.Vector3(0, 21, 13);
const LOOK_AHEAD = new THREE.Vector3(0, 0, -5);
const LANTERN_REACH = 9;

export interface Look {
  tide: number; // 0..1
  night: boolean;
}

interface Marker {
  spotId: string;
  group: THREE.Group;
  shard: THREE.Mesh;
  glows: THREE.MeshStandardMaterial[];
  baseGlow: number;
  x: number;
  z: number;
  phase: number;
}

export class RoamScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.5, 180);
  private readonly world = new THREE.Group();
  private readonly hero = new THREE.Group();
  private readonly lantern = new THREE.PointLight(0xffd59a, 0, LANTERN_REACH * 1.8, 1.3);
  private readonly hemi = new THREE.HemisphereLight(0x8fb2c0, 0x0b0c0f, 1.4);
  private readonly sun = new THREE.DirectionalLight(0xf3e2c0, 1.6);
  private water!: THREE.Mesh;
  private waterY = -2;
  private markers: Marker[] = [];
  private readonly heroMat = new THREE.MeshStandardMaterial({ color: 0xf3ecde, emissive: 0xf3ecde, emissiveIntensity: 0.12, roughness: 0.7 });
  private houses: { x: number; z: number; w: number; mats: THREE.MeshStandardMaterial[] }[] = [];
  private villageKey = '';
  private input = { x: 0, z: 0 };
  private route: { x: number; z: number }[] = [];
  private raf = 0;
  private last = 0;
  private night = false;
  private readonly still: boolean;
  /** The hero's place on the deck. */
  pos = { x: 0, z: 6 };
  /** Called every frame the hero moved, and once after each new village. */
  onMove: (pos: { x: number; z: number }) => void = () => {};
  /** Called when an automatic walk reaches its end. */
  onArrive: () => void = () => {};

  static supported(): boolean {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
    } catch {
      return false;
    }
  }

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.scene.add(this.world, this.hero, this.hemi, this.sun);
    this.sun.position.set(-12, 30, 8);
    this.buildHero();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  private resize(): void {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** The joystick: a direction with length 0..1, x east, z south. */
  setInput(x: number, z: number): void {
    this.input = { x, z };
    if (x || z) this.route = [];
  }

  /** Walks the hero to a spot along the walkways. */
  walkTo(spotId: string): void {
    const m = this.markers.find((k) => k.spotId === spotId);
    if (!m) return;
    const spot = { x: m.x, z: m.z + 1.4, walk: m.group.userData.walk as number };
    // Stop short of the thing itself, on the near side.
    this.route = pathTo(this.pos, spot);
  }

  /** The spot under a screen point, if any. */
  spotAt(clientX: number, clientY: number): string | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    let best: { id: string; d: number } | null = null;
    for (const m of this.markers) {
      const hit = ray.intersectObject(m.group, true)[0];
      if (hit && (!best || hit.distance < best.d)) best = { id: m.spotId, d: hit.distance };
    }
    return best?.id ?? null;
  }

  /** Draws a Region. A new key rebuilds the village; the same key only refreshes its things. */
  setVillage<T>(key: string, village: Village<T>, look: Look, arrive?: { x: number; z: number }): void {
    const fresh = key !== this.villageKey;
    if (fresh) {
      this.villageKey = key;
      this.world.clear();
      this.buildGround(village);
      this.pos = arrive ? { ...arrive } : { x: 0, z: 6 };
      this.route = [];
    }
    for (const m of this.markers) this.world.remove(m.group);
    this.markers = village.spots.map((s) => this.buildMarker(s));
    this.setLook(look, fresh);
    this.placeHero();
    this.placeCamera(true);
    this.onMove(this.pos);
  }

  private setLook(look: Look, snap: boolean): void {
    this.night = look.night;
    const target = -2.3 + look.tide * 2.0;
    if (snap) this.waterY = target;
    this.water.userData.target = target;
    const sky = look.night ? 0x05070a : 0x0f1b1e;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(sky, look.night ? 8 : 26, look.night ? 34 : 70);
    this.hemi.intensity = look.night ? 0.1 : 1.9;
    this.sun.intensity = look.night ? 0.08 : 2.1;
    this.lantern.intensity = look.night ? 140 : 0;
    this.heroMat.emissiveIntensity = look.night ? 0.45 : 0.12;
  }

  start(): void {
    if (this.raf) return;
    this.last = performance.now();
    const tick = (t: number) => {
      this.raf = requestAnimationFrame(tick);
      this.frame(Math.min(0.05, (t - this.last) / 1000), t / 1000);
      this.last = t;
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  // -------------------------------------------------------------- building

  private buildGround<T>(village: Village<T>): void {
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a423a, roughness: 0.95 });
    const plankEdge = new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: 1 });
    const stilt = new THREE.MeshStandardMaterial({ color: 0x241f1b, roughness: 1 });
    const stiltGeo = new THREE.CylinderGeometry(0.16, 0.2, 5, 6);
    for (const w of village.walks) {
      const width = w.x1 - w.x0;
      const depth = w.z1 - w.z0;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.3, depth), wood);
      deck.position.set((w.x0 + w.x1) / 2, -0.15, (w.z0 + w.z1) / 2);
      this.world.add(deck);
      // Plank seams across the walk's length, so movement reads.
      const along = depth > width;
      const span = along ? depth : width;
      for (let s = 1.2; s < span; s += 1.2) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(along ? width : 0.06, 0.02, along ? 0.06 : depth), plankEdge);
        seam.position.set(along ? (w.x0 + w.x1) / 2 : w.x0 + s, 0.01, along ? w.z0 + s : (w.z0 + w.z1) / 2);
        this.world.add(seam);
      }
      for (let s = 0; s <= span; s += 3) {
        for (const side of [0, 1]) {
          const p = new THREE.Mesh(stiltGeo, stilt);
          p.position.set(along ? (side ? w.x1 : w.x0) : w.x0 + s, -2.6, along ? w.z0 + s : side ? w.z1 : w.z0);
          this.world.add(p);
        }
      }
    }
    this.houses = [];
    for (const h of village.houses) {
      // Each house owns its materials so it can thin out when it hides the hero.
      const wall = new THREE.MeshStandardMaterial({ color: 0x3c4245, roughness: 0.9, transparent: true });
      const roof = new THREE.MeshStandardMaterial({ color: 0x1f2326, roughness: 0.9, transparent: true });
      const door = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, roughness: 1, transparent: true });
      this.houses.push({ x: h.x, z: h.z, w: h.w, mats: [wall, roof, door] });
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(h.w, h.h, h.d), wall);
      body.position.y = h.h / 2;
      const top = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(h.w, h.d) / 2 + 0.3, 2.2, 4), roof);
      top.rotation.y = Math.PI / 4;
      top.scale.set(h.w / h.d > 1 ? 1 : h.w / h.d, 1, h.d / h.w > 1 ? 1 : h.d / h.w);
      top.position.y = h.h + 1.1;
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2, 1.1), door);
      d.position.set((h.facing * h.w) / 2 + h.facing * 0.03, 1, 0);
      g.add(body, top, d);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const p = new THREE.Mesh(stiltGeo, stilt);
        p.position.set((sx * h.w) / 2.2, -2.5, (sz * h.d) / 2.2);
        g.add(p);
      }
      g.position.set(h.x, 0, h.z);
      this.world.add(g);
    }
    this.water = new THREE.Mesh(
      new THREE.PlaneGeometry(220, 220, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x0f403b, roughness: 0.3, metalness: 0.15, transparent: true, opacity: 0.94 }),
    );
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set(0, this.waterY, -18);
    this.world.add(this.water);
  }

  private glassMat(glass: Glass, glow: number): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color: GLASS[glass], emissive: GLASS[glass], emissiveIntensity: glow, roughness: 0.4 });
  }

  private lightMat(color: number, glow: number): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: 0.4 });
  }

  private figure(glass: Glass, glow: number, scale = 1): { group: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
    const mat = this.glassMat(glass, glow);
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, 1.3, 8), mat);
    body.position.y = 0.65;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), mat);
    head.position.y = 1.6;
    g.add(body, head);
    g.scale.setScalar(scale);
    return { group: g, mats: [mat] };
  }

  private buildMarker<T>(s: Spot<T>): Marker {
    const glass = KIND_GLASS[s.kind];
    const g = new THREE.Group();
    g.userData.walk = s.walk;
    let mats: THREE.MeshStandardMaterial[] = [];
    let baseGlow = 0.25;
    switch (s.kind) {
      case 'person': {
        const f = this.figure(glass, baseGlow);
        g.add(f.group);
        mats = f.mats;
        break;
      }
      case 'enemy': {
        for (const [dx, dz] of [[-0.8, 0], [0.8, -0.3], [0, -1.1]] as const) {
          const f = this.figure(glass, 0.35, 1.1);
          f.group.position.set(dx, 0, dz);
          g.add(f.group);
          mats.push(...f.mats);
        }
        baseGlow = 0.35;
        break;
      }
      case 'story':
      case 'lock': {
        baseGlow = s.kind === 'story' ? 0.9 : 0.5;
        const mat = s.kind === 'story' ? this.lightMat(STORY_LIGHT, baseGlow) : this.glassMat(glass, baseGlow);
        const pane = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.2, 0.12), mat);
        pane.position.y = 1.1;
        const lead = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, 0.08), new THREE.MeshStandardMaterial({ color: 0x050506 }));
        lead.position.set(0, 1.1, -0.06);
        g.add(lead, pane);
        mats = [mat];
        break;
      }
      case 'chest': {
        const mat = this.glassMat(glass, 0.35);
        const box = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.7), mat);
        box.position.y = 0.35;
        g.add(box);
        mats = [mat];
        baseGlow = 0.35;
        break;
      }
      case 'road': {
        const mat = this.glassMat(glass, 0.45);
        for (const dx of [-1.6, 1.6]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3, 0.3), mat);
          post.position.set(dx, 1.5, 0);
          g.add(post);
        }
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.35, 0.35), mat);
        lintel.position.y = 3;
        g.add(lintel);
        // Gates on the cross walks turn to face along them.
        if (s.walk !== 0) g.rotation.y = Math.PI / 2;
        mats = [mat];
        baseGlow = 0.45;
        break;
      }
      case 'rest': {
        const mat = this.lightMat(STORY_LIGHT, 0.5);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.8, 6), new THREE.MeshStandardMaterial({ color: 0x241f1b }));
        post.position.y = 0.9;
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.34), mat);
        lamp.position.y = 1.95;
        g.add(post, lamp);
        mats = [mat];
        baseGlow = 0.6;
        break;
      }
    }
    // A floating shard of the same glass marks every thing from far off.
    const shardMat = s.kind === 'story' ? this.lightMat(STORY_LIGHT, 0.9) : this.glassMat(glass, 0.9);
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.32), shardMat);
    shard.scale.y = 1.7;
    shard.position.y = s.kind === 'road' ? 4 : s.kind === 'story' || s.kind === 'lock' ? 3 : 2.7;
    g.add(shard);
    mats.push(shardMat);
    g.position.set(s.x, 0, s.z);
    this.world.add(g);
    return { spotId: s.id, group: g, shard, glows: mats, baseGlow, x: s.x, z: s.z, phase: (s.x * 7 + s.z * 3) % 6.28 };
  }

  private buildHero(): void {
    const mat = this.heroMat;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.48, 1.35, 10), mat);
    body.position.y = 0.68;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.31, 14, 10), mat);
    head.position.y = 1.66;
    // A nose of lead shows which way the hero faces.
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.3), new THREE.MeshStandardMaterial({ color: 0x050506 }));
    nose.position.set(0, 1.66, -0.32);
    this.lantern.position.set(0.45, 2.4, -0.5);
    this.hero.add(body, head, nose, this.lantern);
  }

  // --------------------------------------------------------------- per frame

  private placeHero(): void {
    this.hero.position.set(this.pos.x, 0, this.pos.z);
  }

  private placeCamera(snap: boolean): void {
    const want = new THREE.Vector3(this.pos.x, 0, this.pos.z).add(CAMERA_OFFSET);
    if (snap || this.still) this.camera.position.copy(want);
    else this.camera.position.lerp(want, 0.12);
    const look = this.camera.position.clone().sub(CAMERA_OFFSET).add(LOOK_AHEAD);
    this.camera.lookAt(look);
  }

  private frame(dt: number, t: number): void {
    let dx = this.input.x;
    let dz = this.input.z;
    if (this.route.length) {
      const next = this.route[0]!;
      const ax = next.x - this.pos.x;
      const az = next.z - this.pos.z;
      const d = Math.hypot(ax, az);
      if (d < 0.15) {
        this.route.shift();
        if (!this.route.length) this.onArrive();
        dx = dz = 0;
      } else {
        dx = ax / d;
        dz = az / d;
        const stepLen = Math.min(d, SPEED * dt);
        dx *= stepLen / (SPEED * dt);
        dz *= stepLen / (SPEED * dt);
      }
    }
    if (dx || dz) {
      const before = this.pos;
      this.pos = slide(this.pos.x, this.pos.z, dx * SPEED * dt, dz * SPEED * dt);
      if (this.route.length && before.x === this.pos.x && before.z === this.pos.z) this.route = [];
      this.hero.rotation.y = Math.atan2(-dx, -dz);
      this.placeHero();
      this.onMove(this.pos);
    }
    this.placeCamera(false);
    // A house between the camera and the hero thins to a ghost of itself.
    for (const h of this.houses) {
      const hides = h.z > this.pos.z && h.z - this.pos.z < 10 && Math.abs(h.x - this.pos.x) < h.w / 2 + 1.2;
      const want = hides ? 0.28 : 1;
      for (const m of h.mats) {
        m.opacity += (want - m.opacity) * Math.min(1, dt * 8);
        m.depthWrite = m.opacity > 0.9;
      }
    }
    // The water creeps to the Tide's level; it never jumps.
    const target = this.water.userData.target as number;
    this.waterY += (target - this.waterY) * Math.min(1, dt * 0.8);
    this.water.position.y = this.waterY + (this.still ? 0 : Math.sin(t * 0.7) * 0.05);
    for (const m of this.markers) {
      if (!this.still) {
        m.shard.position.y += Math.sin(t * 1.6 + m.phase) * 0.004;
        m.shard.rotation.y = t * 0.6 + m.phase;
      }
      // At night, things wake in their glass colour when the lantern reaches them.
      const dist = Math.hypot(m.x - this.pos.x, m.z - this.pos.z);
      const wake = !this.night ? 1 : dist < LANTERN_REACH ? 1.4 : 0.35;
      for (const mat of m.glows) mat.emissiveIntensity = (mat === m.shard.material ? 0.9 : m.baseGlow) * wake;
    }
    this.renderer.render(this.scene, this.camera);
  }
}
