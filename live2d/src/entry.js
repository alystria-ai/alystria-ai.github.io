// Mao (Live2D sample model, (C) Live2D Inc., used under the Live2D Free Material License).
// Bundled with: npm run build  ->  ../../site/live2d/mao-live2d.js
// The Cubism Core script must already be on the page (the site loads it first).
import { Application, extensions, Ticker } from "pixi.js";
import { Live2DModel, Live2DPlugin } from "untitled-pixi-live2d-engine/cubism";

extensions.add(Live2DPlugin);

const MODEL_URL = "live2d/mao/Mao.model3.json";
// Model canvas units (5800 x 8400): hat tip is near y 360, the head centre near (2900, 1900)
const FRAME = { cx: 2900, y0: 300, y1: 8300, w: 4500 };
const HEAD = { x: 2900, y: 1900 };

// [group, index, seconds] : every Mao motion loops, so we time them ourselves
const CALM = [
  ["Idle", 0, 5.57 * 2],
  ["Idle", 1, 5.57],
  ["Idle", 0, 5.57],
  ["TapBody", 0, 3.47],
  ["TapBody", 1, 4.4],
];
const GESTURES = { hat: ["TapBody", 2, 4.2], sparkle: ["TapBody", 3, 7.8], heart: ["TapBody", 4, 9.3], rabbit: ["TapBody", 5, 9.2] };
const VOWELS = ["A", "I", "U", "E", "O"];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// The Live2D engine asks the graphics card for its settings on every frame, and each question waits for the card.
// This was 70 percent of her drawing time. The settings only change through the calls below, so we note them as they pass.
function rememberSettings(gl) {
  const known = new Map();
  const ask = gl.getParameter.bind(gl);
  const note = (call, names, read = (...args) => args) => {
    const real = gl[call].bind(gl);
    for (const name of names) known.set(name, ask(name));
    gl[call] = (...args) => { read(...args).forEach((v, i) => known.set(names[i], v)); real(...args); };
  };
  const BLEND = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA];
  note("frontFace", [gl.FRONT_FACE]);
  note("cullFace", [gl.CULL_FACE_MODE]);
  note("activeTexture", [gl.ACTIVE_TEXTURE]);
  note("blendFuncSeparate", BLEND);
  note("blendFunc", BLEND, (from, to) => [from, to, from, to]);
  note("colorMask", [gl.COLOR_WRITEMASK], (...rgba) => [rgba]);
  note("viewport", [gl.VIEWPORT], (...box) => [box]);
  gl.getParameter = (name) => (known.has(name) ? known.get(name) : ask(name));
}

export async function createMao(host, { width, height, state }) {
  const app = new Application();
  await app.init({
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(2, Math.max(1.1, devicePixelRatio || 1)),
    width,
    height,
    preference: "webgl",
    autoStart: false, // she keeps her own time, see beat()
  });
  // Pixi keeps a second clock for its own mouse events, on every screen refresh. She takes none of those, so it can stop.
  Ticker.system.autoStart = false;
  Ticker.system.stop();
  app.canvas.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;display:block;pointer-events:none";
  host.appendChild(app.canvas);
  rememberSettings(app.renderer.gl);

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
  let pace = 17;
  let slow = 0; // until when
  let lively = true;
  let t = 0;
  let sleepAmt = 0;
  let happyAmt = 0;
  let dizzyAmt = 0;
  const mood = { sad: 0, surprised: 0, shy: 0, pout: 0 };
  const mouth = { A: 0, I: 0, U: 0, E: 0, O: 0 };
  let lx = 0, ly = 0;
  let firstFrame = () => {};
  const ready = new Promise((r) => (firstFrame = r));

  // same hook the engine applies gaze in: after motions, before physics, so the hat and hair swing with her head
  internal.updateFocus = () => {
    const now = performance.now();
    // on a busy or slow computer she moves at 30 frames a second for a while, which leaves the rest for the page
    const gap = now - last;
    if (lively && gap < 500) pace += (gap - pace) * 0.03;
    if (pace > 27) { slow = now + 20000; pace = 17; }
    const dt = Math.min(0.1, gap / 1000);
    last = now;
    t += dt;
    const s = state();
    const k = 1 - Math.exp(-dt * 7);
    sleepAmt += ((s.sleeping ? 1 : 0) - sleepAmt) * k;
    happyAmt += ((s.happy ? 1 : 0) - happyAmt) * k * 1.4;
    dizzyAmt += ((s.dizzy ? 1 : 0) - dizzyAmt) * k;
    for (const m in mood) mood[m] += ((s.mood === m ? 1 : 0) - mood[m]) * k;
    // s.mouth is [vowel, how open]: her lips follow what she is saying
    const lips = 1 - Math.exp(-dt * 24);
    for (const v of VOWELS) mouth[v] += ((s.mouth && s.mouth[0] === v ? s.mouth[1] : 0) - mouth[v]) * lips;
    const talking = Math.max(...VOWELS.map((v) => mouth[v]));
    const toX = clamp(s.lookX, -1, 1), toY = clamp(s.lookY, -1, 1);
    lx += (toX - lx) * k;
    ly += (toY - ly) * k;

    // 60 frames a second while she talks, gestures, looks around or changes her face, 30 while she just stands there
    lively = now > slow && (busy || talking > 0.02 || (s.mouth && s.mouth[1] > 0.02) || s.dizzy || dizzyAmt > 0.02 || Math.abs(toX - lx) + Math.abs(toY - ly) > 0.05);
    const awake = 1 - sleepAmt;
    add("ParamAngleX", lx * 22 * awake);
    add("ParamAngleY", -ly * 16 * awake - sleepAmt * 14);
    add("ParamAngleZ", Math.sin(t * 9) * 14 * dizzyAmt + sleepAmt * 7);
    add("ParamBodyAngleX", lx * 5 * awake);

    const open = (1 - blinkAmount(now)) * (1 - sleepAmt) * (1 - 0.35 * dizzyAmt) * (1 + 0.2 * mood.surprised);
    set("ParamEyeLOpen", clamp(open, 0, 1.2));
    set("ParamEyeROpen", clamp(open, 0, 1.2));
    set("ParamEyeLSmile", happyAmt);
    set("ParamEyeRSmile", happyAmt);
    set("ParamEyeBallX", clamp(lx + Math.sin(t * 11) * dizzyAmt, -1, 1) * awake);
    set("ParamEyeBallY", clamp(-ly + Math.cos(t * 9) * dizzyAmt, -1, 1) * awake);
    set("ParamCheek", clamp(happyAmt + dizzyAmt * 0.4 + mood.shy, 0, 1));
    set("ParamEyeEffect", happyAmt);
    set("ParamMouthUp", clamp(happyAmt * 0.9 - mood.sad - mood.pout, -1, 1));
    set("ParamMouthDown", mood.sad);
    set("ParamMouthAngry", mood.pout);
    set("ParamMouthAngryLine", mood.pout);
    for (const side of ["L", "R"]) {
      add(`ParamBrow${side}Angle`, -mood.sad - mood.shy * 0.8);
      add(`ParamBrow${side}Form`, mood.surprised - mood.sad - mood.shy * 0.8);
      add(`ParamBrow${side}Y`, mood.surprised * 0.6 - mood.pout * 0.4);
      add(`ParamEye${side}Form`, mood.pout);
    }
    add("ParamAngleZ", Math.sin(t * 3.1) * 3 * talking);
    set("ParamA", Math.max(mouth.A, happyAmt * 0.4 * (1 - Math.min(1, talking * 3))));
    set("ParamI", mouth.I);
    set("ParamU", mouth.U);
    set("ParamE", mouth.E);
    set("ParamO", Math.max(mouth.O, dizzyAmt * 0.5, mood.surprised * 0.45 * (1 - Math.min(1, talking * 3))));
    firstFrame();
  };

  // Asking for a frame only when one is due lets the browser rest in between, which matters most on 144 and 240 Hz screens.
  let paused = false;
  let timer = 0;
  let frame = 0;
  let lost = false;
  const beat = (from = performance.now()) => {
    if (lost) return;
    // counted from the last screen refresh, so a slow frame does not make her miss the next one too
    timer = setTimeout(() => {
      frame = requestAnimationFrame((now) => { app.ticker.update(now); beat(now); });
    }, Math.max(0, from + (lively ? 9 : 24) - performance.now()));
  };
  const halt = () => { clearTimeout(timer); cancelAnimationFrame(frame); };
  beat();
  // when the graphics card drops her she stops for good, and the page shows its drawing of her instead
  app.canvas.addEventListener("webglcontextlost", () => { lost = true; halt(); });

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
      // when motion is off she still needs a moment to be drawn and for her hair to settle
      if (p) ready.then(() => setTimeout(() => { if (paused) halt(); }, 700));
      else { halt(); last = performance.now(); beat(); }
    },
    resize(w, h) {
      if (Math.round(w) === Math.round(width) && Math.round(h) === Math.round(height)) return;
      app.renderer.resize(w, h);
      app.canvas.style.width = app.canvas.style.height = "100%"; // the renderer writes its own size here
      layout(w, h);
      app.render(); // straight away, so there is no empty frame
    },
    snapshot: () => app.renderer.extract.base64(app.stage),
    headAt: () => ({ x: width / 2 + (HEAD.x - FRAME.cx) * scale, y: (HEAD.y - FRAME.y0) * scale }),
    destroy() {
      halt();
      clearTimeout(motionTimer);
      app.destroy(true, { children: true });
    },
  };
}
