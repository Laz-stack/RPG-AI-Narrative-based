/**
 * A virtual joystick: press anywhere on the base and drag. Reports a direction
 * with length 0..1 (x east, z south). Arrow keys and WASD do the same.
 */
export function joystick(base: HTMLElement, knob: HTMLElement, report: (x: number, z: number) => void): () => void {
  let id: number | null = null;
  let cx = 0;
  let cy = 0;
  const radius = () => base.clientWidth / 2 - knob.clientWidth / 4;

  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const r = radius();
    const len = Math.hypot(dx, dy);
    if (len > r) {
      dx = (dx / len) * r;
      dy = (dy / len) * r;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const m = Math.min(1, len / r);
    // A small dead zone keeps a resting thumb still.
    report(m < 0.15 ? 0 : (dx / r), m < 0.15 ? 0 : (dy / r));
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = null;
    knob.style.transform = '';
    base.classList.remove('held');
    report(0, 0);
  };
  const start = (e: PointerEvent) => {
    if (id !== null) return;
    id = e.pointerId;
    const r = base.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    base.setPointerCapture(e.pointerId);
    base.classList.add('held');
    move(e);
    e.preventDefault();
  };
  base.addEventListener('pointerdown', start);
  base.addEventListener('pointermove', move);
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);

  const keys = new Set<string>();
  const keyMap: Record<string, [number, number]> = {
    ArrowUp: [0, -1], KeyW: [0, -1],
    ArrowDown: [0, 1], KeyS: [0, 1],
    ArrowLeft: [-1, 0], KeyA: [-1, 0],
    ArrowRight: [1, 0], KeyD: [1, 0],
  };
  const fromKeys = () => {
    let x = 0;
    let z = 0;
    for (const k of keys) {
      x += keyMap[k]![0];
      z += keyMap[k]![1];
    }
    const len = Math.hypot(x, z) || 1;
    report(x / len, z / len);
  };
  const down = (e: KeyboardEvent) => {
    if (!(e.code in keyMap) || (e.target as HTMLElement).closest('input, textarea, select')) return;
    keys.add(e.code);
    fromKeys();
    e.preventDefault();
  };
  const up = (e: KeyboardEvent) => {
    if (!keys.delete(e.code)) return;
    fromKeys();
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
  };
}
