"use strict";

/* =========================================================
   1. Configuração e estado
   ========================================================= */

// Paleta: cada cor é uma fonte de luz
const COLORS = [
  { id: "filamento", name: "Filamento", hex: "#FFB86B" },
  { id: "sodio",     name: "Sódio",     hex: "#FF7A1A" },
  { id: "neon",      name: "Neon",      hex: "#FF4D6D" },
  { id: "fosforo",   name: "Fósforo",   hex: "#8CFFB0" },
  { id: "mercurio",  name: "Mercúrio",  hex: "#9CCBFF" },
  { id: "luar",      name: "Luar",      hex: "#E8E4DA" },
];

const KEY = "lume:v1";

// Modo demonstração (?demo): usado no celular desenhado da página /lume/.
// Não salva nada, não pede tela acesa e não instala o modo offline,
// para quem brinca na página não bagunçar o próprio app instalado.
const DEMO = new URLSearchParams(location.search).has("demo");
const MAX_TIMER = (99 * 3600 + 59 * 60 + 59) * 1000;
const MAX_FAVS = 6;   // cabe numa linha em celular deitado

const DEFAULT = {
  mode: "clock",                 // clock | sw (cronômetro) | tm (timer)
  color: "filamento",
  sw: { running: false, startedAt: 0, acc: 0 },
  tm: { duration: 5 * 60000, left: 5 * 60000, running: false, endsAt: 0, finished: false },
  sel: "m",                      // grupo escolhido ao configurar o timer
  favs: [30, 60, 90].map((m) => m * 60000),  // tempos favoritos, em ms
};

// Carrega o estado salvo; se algo estiver corrompido, volta ao padrão
function load() {
  if (DEMO) return structuredClone(DEFAULT);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (!saved) return structuredClone(DEFAULT);
    return {
      ...structuredClone(DEFAULT), ...saved,
      sw: { ...DEFAULT.sw, ...saved.sw },
      tm: { ...DEFAULT.tm, ...saved.tm },
    };
  } catch { return structuredClone(DEFAULT); }
}
function save() {
  if (DEMO) return;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* modo privado */ }
}

const state = load();

/* =========================================================
   2. Referências ao HTML
   ========================================================= */

const $ = (s) => document.querySelector(s);
const app = $("#app");
const readout = $("#readout");
const groups = { h: $('[data-unit="h"]'), m: $('[data-unit="m"]'), s: $('[data-unit="s"]') };
const actions = $("#actions");
const wakeEl = $("#wake");
const announce = $("#announce");
const favsEl = $("#favs");
let editingFavs = false;   // modo de remover favoritos (não é salvo)

/* =========================================================
   3. Tempo: tudo é calculado a partir de marcas de horário,
      nunca somando "1 segundo" a cada tique. Assim o app
      não atrasa quando o celular desacelera o JavaScript.
   ========================================================= */

const pad = (n) => String(n).padStart(2, "0");

function split(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  return { h: Math.floor(t / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
}

function swElapsed(now) {
  const { running, startedAt, acc } = state.sw;
  return running ? acc + (now - startedAt) : acc;
}

function tmLeft(now) {
  const tm = state.tm;
  return tm.running ? tm.endsAt - now : tm.left;
}

// O que o mostrador deve exibir agora
function currentValue(now) {
  if (state.mode === "clock") {
    const d = new Date(now);
    return { h: d.getHours(), m: d.getMinutes(), s: d.getSeconds() };
  }
  if (state.mode === "sw") return split(swElapsed(now));
  // Timer arredonda para cima: mostra 00:00:01 até o último instante
  return split(Math.ceil(tmLeft(now) / 1000) * 1000);
}

/* =========================================================
   4. Desenho na tela
   ========================================================= */

let lastText = "";

function tick() {
  const now = Date.now();

  // Timer chegou a zero (inclusive se o app estava fechado)
  if (state.tm.running && state.tm.endsAt <= now) finishTimer();

  const v = currentValue(now);
  const text = pad(v.h) + pad(v.m) + pad(v.s);
  if (text !== lastText) {           // só mexe no DOM quando muda
    groups.h.textContent = pad(v.h);
    groups.m.textContent = pad(v.m);
    groups.s.textContent = pad(v.s);
    readout.setAttribute("aria-label", `${pad(v.h)}:${pad(v.m)}:${pad(v.s)}`);
    lastText = text;
  }
}

function timerIsSetup() {
  const tm = state.tm;
  return state.mode === "tm" && !tm.running && !tm.finished && tm.left === tm.duration;
}

// Redesenha botões e estados sempre que algo muda (não a cada segundo)
function render() {
  document.querySelectorAll(".modes button").forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode)));

  const color = COLORS.find((c) => c.id === state.color) || COLORS[0];
  document.documentElement.style.setProperty("--c", color.hex);
  document.querySelectorAll(".swatches button").forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.color === color.id)));

  const editing = timerIsSetup();
  readout.classList.toggle("editing", editing);
  readout.classList.toggle("done", state.mode === "tm" && state.tm.finished);
  for (const [unit, el] of Object.entries(groups)) {
    el.disabled = !editing;
    el.setAttribute("aria-pressed", String(editing && state.sel === unit));
    el.setAttribute("aria-label", { h: "Horas", m: "Minutos", s: "Segundos" }[unit]);
  }

  renderActions();
  renderFavs();
  lastText = "";
  tick();
  poke();
}

function btn(label, onClick, opts = {}) {
  const b = document.createElement("button");
  b.textContent = label;
  if (opts.cls) b.className = opts.cls;
  if (opts.aria) b.setAttribute("aria-label", opts.aria);
  if (opts.disabled) b.disabled = true;
  b.addEventListener("click", onClick);
  return b;
}

function renderActions() {
  actions.replaceChildren();
  const add = (...b) => actions.append(...b);

  if (state.mode === "sw") {
    const { running, acc } = state.sw;
    add(btn(running ? "Pausar" : acc ? "Continuar" : "Iniciar", toggleSw, { cls: "main" }));
    add(btn("Zerar", resetSw, { disabled: !running && !acc }));
  }

  if (state.mode === "tm") {
    const tm = state.tm;
    if (tm.finished) {
      add(btn("Parar", dismissTimer, { cls: "main" }));
    } else if (timerIsSetup()) {
      const unitName = { h: "horas", m: "minutos", s: "segundos" }[state.sel];
      add(stepper(-1, "−", `Diminuir ${unitName}`));
      add(btn("Iniciar", toggleTm, { cls: "main", disabled: tm.duration === 0 }));
      add(stepper(+1, "+", `Aumentar ${unitName}`));
    } else {
      add(btn(tm.running ? "Pausar" : "Continuar", toggleTm, { cls: "main" }));
      add(btn("Zerar", resetTm));
    }
  }
}

/* =========================================================
   5. Cronômetro
   ========================================================= */

function toggleSw() {
  const sw = state.sw, now = Date.now();
  if (sw.running) { sw.acc += now - sw.startedAt; sw.running = false; }
  else { sw.startedAt = now; sw.running = true; }
  save(); render();
}
function resetSw() {
  state.sw = { running: false, startedAt: 0, acc: 0 };
  save(); render();
}

/* =========================================================
   6. Timer
   ========================================================= */

function toggleTm() {
  const tm = state.tm, now = Date.now();
  if (tm.running) { tm.left = Math.max(0, tm.endsAt - now); tm.running = false; }
  else if (tm.left > 0) { tm.endsAt = now + tm.left; tm.running = true; }
  save(); render();
}
function resetTm() {
  Object.assign(state.tm, { left: state.tm.duration, running: false, endsAt: 0, finished: false });
  save(); render();
}
function finishTimer() {
  Object.assign(state.tm, { left: 0, running: false, finished: true });
  state.mode = "tm";   // se estava em outro modo, volta para o timer piscar
  save();
  announce.textContent = "Tempo esgotado";
  render();
}
function dismissTimer() {
  announce.textContent = "";
  resetTm();   // volta para a duração configurada, pronto para repetir
}

// Ajusta só o grupo escolhido, sem "transbordar" para o vizinho
function step(dir) {
  const v = split(state.tm.duration);
  const u = state.sel;
  const limit = u === "h" ? 100 : 60;
  v[u] = (v[u] + dir + limit) % limit;
  const ms = Math.min(MAX_TIMER, ((v.h * 60 + v.m) * 60 + v.s) * 1000);
  state.tm.duration = state.tm.left = ms;
  save();
  // Não chama render(): recriar os botões no meio do "segurar"
  // perderia o pointerup e o ajuste não pararia mais.
  lastText = "";
  tick();
  const start = actions.querySelector(".main");
  if (start) start.disabled = ms === 0;
  renderFavs();   // seguro: os favoritos ficam fora da linha dos botões +/−
}

// Botão +/−: toque simples ajusta 1; segurar repete
function stepper(dir, label, aria) {
  const b = document.createElement("button");
  b.className = "step";
  b.textContent = label;
  b.setAttribute("aria-label", aria);
  let delay, repeat;
  const stop = () => { clearTimeout(delay); clearInterval(repeat); };
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    step(dir);
    delay = setTimeout(() => { repeat = setInterval(() => step(dir), 90); }, 400);
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => b.addEventListener(ev, stop));
  // Teclado (Enter/Espaço) gera click com detail 0
  b.addEventListener("click", (e) => { if (e.detail === 0) step(dir); });
  return b;
}

/* =========================================================
   6b. Tempos favoritos: um toque e o timer já começa
   ========================================================= */

// 30 min, 60 min, 90 min, 2 min 30 s, 45 s
function favLabel(ms) {
  const t = Math.round(ms / 1000);
  const min = Math.floor(t / 60), s = t % 60;
  if (!min) return `${s} s`;
  return s ? `${min} min ${s} s` : `${min} min`;
}

function startFav(ms) {
  Object.assign(state.tm, { duration: ms, left: ms, endsAt: Date.now() + ms, running: true, finished: false });
  save(); render();
}

function addFav() {
  const ms = state.tm.duration;
  if (!ms || state.favs.includes(ms) || state.favs.length >= MAX_FAVS) return;
  state.favs = [...state.favs, ms].sort((a, b) => a - b);
  save(); render();
}

function removeFav(ms) {
  state.favs = state.favs.filter((f) => f !== ms);
  if (!state.favs.length) editingFavs = false;
  save(); render();
}

function renderFavs() {
  favsEl.replaceChildren();
  if (!timerIsSetup()) return;   // só aparecem ao configurar o timer

  for (const ms of state.favs) {
    const label = favLabel(ms);
    favsEl.append(editingFavs
      ? btn(`${label} ×`, () => removeFav(ms), { cls: "fav removing", aria: `Remover ${label}` })
      : btn(label, () => startFav(ms), { cls: "fav", aria: `Iniciar ${label}` }));
  }

  if (editingFavs) {
    favsEl.append(btn("Concluir", () => { editingFavs = false; render(); }, { cls: "tool" }));
    return;
  }
  const d = state.tm.duration;
  const full = state.favs.length >= MAX_FAVS;
  if (d && !state.favs.includes(d)) {
    favsEl.append(btn(full ? "Limite de 6 favoritos" : `Guardar ${favLabel(d)}`, addFav,
      { cls: "tool", disabled: full }));
  }
  if (state.favs.length) {
    favsEl.append(btn("Editar", () => { editingFavs = true; render(); }, { cls: "tool" }));
  }
}

/* =========================================================
   7. Interface: modos, cores, teclado
   ========================================================= */

document.querySelectorAll(".modes button").forEach((b) =>
  b.addEventListener("click", () => { state.mode = b.dataset.mode; editingFavs = false; save(); render(); }));

const swatches = $("#swatches");
for (const c of COLORS) {
  const b = document.createElement("button");
  b.dataset.color = c.id;
  b.style.setProperty("--s", c.hex);
  b.setAttribute("aria-label", c.name);
  b.title = c.name;
  b.addEventListener("click", () => { state.color = c.id; save(); render(); });
  swatches.append(b);
}

for (const [unit, el] of Object.entries(groups)) {
  el.addEventListener("click", () => { state.sel = unit; save(); render(); });
}

// Atalhos para quem usa no computador
document.addEventListener("keydown", (e) => {
  if (e.target.closest("button") && (e.key === " " || e.key === "Enter")) return;
  const order = ["h", "m", "s"];
  if (e.key === " ") {
    e.preventDefault();
    if (state.mode === "sw") toggleSw();
    if (state.mode === "tm") state.tm.finished ? dismissTimer() : toggleTm();
  } else if (e.key.toLowerCase() === "r") {
    if (state.mode === "sw") resetSw();
    if (state.mode === "tm") resetTm();
  } else if (timerIsSetup() && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
    e.preventDefault(); step(e.key === "ArrowUp" ? 1 : -1);
  } else if (timerIsSetup() && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    const i = order.indexOf(state.sel) + (e.key === "ArrowRight" ? 1 : -1);
    state.sel = order[(i + 3) % 3]; save(); render();
  }
  poke();
});

/* =========================================================
   8. Modo silencioso: controles somem após 4 s parados
   ========================================================= */

let hideTimer;
function canQuiet() {
  if (state.mode === "clock") return true;
  if (state.mode === "sw") return state.sw.running;
  return state.tm.running;
}
function poke() {
  app.classList.remove("quiet");
  clearTimeout(hideTimer);
  if (canQuiet()) hideTimer = setTimeout(() => app.classList.add("quiet"), 4000);
}

// Captura o toque antes dos botões: com a tela "quieta", o primeiro
// toque só revela os controles (os botões estão sem pointer-events).
app.addEventListener("pointerdown", (e) => {
  if (state.mode === "tm" && state.tm.finished && !e.target.closest("button")) {
    dismissTimer();
  }
  poke();
  keepAwake();
  lockLandscape();
}, { capture: true });

/* =========================================================
   9. Tela sempre acesa (Screen Wake Lock API)
   ========================================================= */

let wakeLock = null;

async function keepAwake() {
  if (DEMO) { wakeEl.textContent = ""; return; }
  if (!("wakeLock" in navigator)) { setWake("off", "Este navegador pode apagar a tela"); return; }
  if (document.visibilityState !== "visible") return;
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    setWake("on", "Tela sempre acesa");
    wakeLock.addEventListener("release", () => setWake("off", "Toque para manter a tela acesa"));
  } catch {
    setWake("off", "Toque para manter a tela acesa");
  }
}
function setWake(stateName, text) {
  wakeEl.textContent = text;
  wakeEl.dataset.state = stateName;
}
// O sistema solta a trava quando o app vai para segundo plano; pedimos de novo na volta
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") { keepAwake(); render(); }
});

/* =========================================================
   10. Trava de paisagem (Android). No iPhone quem resolve é o CSS.
   ========================================================= */

let triedLock = false;
async function lockLandscape() {
  if (DEMO) return;
  if (triedLock) return;
  triedLock = true;
  try { await screen.orientation?.lock?.("landscape"); } catch { /* sem suporte: o CSS gira */ }
}

/* =========================================================
   11. Proteção contra marca na tela (OLED): a cada minuto o
       mostrador anda alguns pixels, imperceptível a olho nu.
   ========================================================= */

function drift() {
  const r = (max) => ((Math.random() * 2 - 1) * max).toFixed(2);
  readout.style.setProperty("--dx", `${r(1.2)}cqw`);
  readout.style.setProperty("--dy", `${r(2)}cqh`);
}
setInterval(drift, 60000);

/* =========================================================
   12. Início
   ========================================================= */

render();
keepAwake();
setInterval(tick, 100);  // 10x por segundo; o DOM só muda quando o número muda

if ("serviceWorker" in navigator && !DEMO) {
  navigator.serviceWorker.register("sw.js").catch(() => { /* sem offline, mas o app funciona */ });
}
