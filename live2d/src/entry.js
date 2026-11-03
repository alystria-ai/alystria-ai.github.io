// Mao (Live2D sample model, (C) Live2D Inc., used under the Live2D Free Material License).
// Bundled with: npm run build  ->  ../../site/live2d/mao-live2d.js
// The Cubism Core script must already be on the page (the site loads it first).
import { Application, extensions } from "pixi.js";
import { Live2DModel, Live2DPlugin } from "untitled-pixi-live2d-engine/cubism";

extensions.add(Live2DPlugin);

const MODEL_URL = "live2d/mao/Mao.model3.json";
// Model canvas units (5800 x 8400): hat tip is near y 360, the head centre near (2900, 1900)
const FRAME = { cx: 2900, y0: 300, y1: 5000, w: 3400 };
const HEAD = { x: 2900, y: 1900 };

// [group, index, seconds] : every Mao motion loops, so we time them ourselves
const CALM = [
  ["Idle", 0, 5.57 * 2],
  ["Idle", 1, 5.57],
  ["Idle", 0, 5.57],
  ["TapBody", 0, 3.47],
  ["TapBody", 1, 4.4],
];
const GESTURES = { hat: ["TapBody", 2, 4.2], sparkle: ["TapBody", 3, 7.8], heart: ["TapBody", 4, 9.3] };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export async function createMao(host, { width, height, state }) {
  const app = new Application();
  await app.init({
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(2, Math.max(1.5, (devicePixelRatio || 1) * 1.25)),
    width,
    height,
    preference: "webgl",
  });
  app.canvas.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;display:block;pointer-events:none";
  host.appendChild(app.canvas);

  const model = await Live2DModel.from(new URL(MODEL_URL, document.baseURI).href, {
    autoHitTest: false,
    autoFocus: false,
    eyeBlink: false,
    breathDepth: 0,
    ticker: app.ticker,
  });
  app.stage.addChild(model);

  let scale = 1;
  const layout = (w, h) => {
    width = w;
    height = h;
    scale = Math.max(h / (FRAME.y1 - FRAME.y0), w / FRAME.w);
    model.scale.set(scale);
    model.position.set(w / 2 - FRAME.cx * scale, -FRAME.y0 * scale);
  };
  layout(width, height);

  const internal = model.internalModel;
  const core = internal.coreModel;
  const index = {};
  for (let i = 0; i < core.getParameterCount(); i++) {
    const h = core.getParameterId(i);
    const id = typeof h === "string" ? h : (() => { const s = h.getString?.(); return typeof s === "string" ? s : s?.s ?? ""; })();
    if (id) index[id] = i;
  }
  const set = (id, v) => { const i = index[id]; if (i !== undefined && Number.isFinite(v)) core.setParameterValueByIndex(i, v, 1); };
  const add = (id, v) => { const i = index[id]; if (i !== undefined && Number.isFinite(v)) core.addParameterValueByIndex(i, v); };

  // body motion: a calm loop with the odd sway, and one-off gestures on request
  let motionTimer = 0;
  let busy = false;
  const play = (g, i, seconds, then) => {
    void model.motion(g, i, 3);
    clearTimeout(motionTimer);
    motionTimer = setTimeout(then, Math.max(1, seconds) * 1000 - 120);
  };
  const idle = () => {
    busy = false;
    const [g, i, s] = CALM[Math.floor(Math.random() * CALM.length)];
    play(g, i, s, idle);
  };
  idle();

  // our own blink, because we drive the eyes (sleep, smile, dizzy) ourselves
  let blinkAt = performance.now() + 1800;
  let blinkPhase = -1;
  const blinkAmount = (now) => {
    if (blinkPhase < 0) {
      if (now > blinkAt) blinkPhase = now;
      return 0;
    }
    const t = (now - blinkPhase) / 160;
    if (t >= 1) { blinkPhase = -1; blinkAt = now + 2200 + Math.random() * 3000; return 0; }
    return Math.sin(t * Math.PI);
  };

  let last = performance.now();
  let t = 0;
  let sleepAmt = 0;
  let happyAmt = 0;
  let dizzyAmt = 0;
  let lx = 0, ly = 0;
  let firstFrame = () => {};
  const ready = new Promise((r) => (firstFrame = r));

  // same hook the engine applies gaze in: after motions, before physics, so the hat and hair swing with her head
  internal.updateFocus = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    t += dt;
    const s = state();
    const k = 1 - Math.exp(-dt * 7);
    sleepAmt += ((s.sleeping ? 1 : 0) - sleepAmt) * k;
    happyAmt += ((s.happy ? 1 : 0) - happyAmt) * k * 1.4;
    dizzyAmt += ((s.dizzy ? 1 : 0) - dizzyAmt) * k;
    lx += (clamp(s.lookX, -1, 1) - lx) * k;
    ly += (clamp(s.lookY, -1, 1) - ly) * k;

    const awake = 1 - sleepAmt;
    add("ParamAngleX", lx * 22 * awake);
    add("ParamAngleY", -ly * 16 * awake - sleepAmt * 14);
    add("ParamAngleZ", Math.sin(t * 9) * 14 * dizzyAmt + sleepAmt * 7);
    add("ParamBodyAngleX", lx * 5 * awake);

    const open = (1 - blinkAmount(now)) * (1 - sleepAmt) * (1 - 0.35 * dizzyAmt);
    set("ParamEyeLOpen", clamp(open, 0, 1.1));
    set("ParamEyeROpen", clamp(open, 0, 1.1));
    set("ParamEyeLSmile", happyAmt);
    set("ParamEyeRSmile", happyAmt);
    set("ParamEyeBallX", clamp(lx + Math.sin(t * 11) * dizzyAmt, -1, 1) * awake);
    set("ParamEyeBallY", clamp(-ly + Math.cos(t * 9) * dizzyAmt, -1, 1) * awake);
    set("ParamCheek", clamp(happyAmt + dizzyAmt * 0.4, 0, 1));
    set("ParamEyeEffect", happyAmt);
    set("ParamMouthUp", happyAmt * 0.9);
    set("ParamA", happyAmt * 0.4);
    set("ParamO", dizzyAmt * 0.5);
    firstFrame();
  };

  let paused = false;
  return {
    ready,
    gesture(name) {
      const g = GESTURES[name];
      if (!g || busy) return;
      busy = true;
      play(g[0], g[1], g[2], idle);
    },
    setPaused(p) {
      if (p === paused) return;
      paused = p;
      if (p) app.ticker.stop();
      else { last = performance.now(); app.ticker.start(); }
    },
    resize(w, h) {
      if (Math.round(w) === Math.round(width) && Math.round(h) === Math.round(height)) return;
      app.renderer.resize(w, h);
      layout(w, h);
    },
    snapshot: () => app.renderer.extract.base64(app.stage),
    headAt: () => ({ x: width / 2 + (HEAD.x - FRAME.cx) * scale, y: (HEAD.y - FRAME.y0) * scale }),
    destroy() {
      clearTimeout(motionTimer);
      app.destroy(true, { children: true });
    },
  };
}
