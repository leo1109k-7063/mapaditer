// 최소 DOM/캔버스 스텁: Node나 브라우저 없이 QuickJS로 mapaditer의 HTML 스크립트를 실행하기 위한 것.
// 실제 렌더링을 대신하지는 않지만, 색상 지정(fillStyle/fillRect)과 putImageData 결과는 기록하므로
// 타일 코드 → 색 매핑과 파싱/검증 로직은 그대로 검사할 수 있다.
(function () {
  if (!Object.hasOwn) Object.hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  const els = new Map();
  globalThis.__alerts = [];
  globalThis.__els = els;

  function mkCtx(label) {
    const ctx = {
      __label: label,
      __fills: [],
      __lastImage: null,
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      font: '10px sans-serif',
      globalAlpha: 1,
      imageSmoothingEnabled: false
    };
    const noop = () => {};
    ['clearRect', 'drawImage', 'setTransform', 'resetTransform', 'save', 'restore',
      'translate', 'scale', 'rotate', 'beginPath', 'closePath', 'ellipse', 'arc',
      'fill', 'stroke', 'strokeRect', 'moveTo', 'lineTo', 'clip', 'rect',
      'bezierCurveTo', 'quadraticCurveTo', 'fillText', 'strokeText'].forEach(m => { ctx[m] = noop; });
    ctx.fillRect = (x, y, w, h) => { ctx.__fills.push({ x, y, w, h, c: ctx.fillStyle }); };
    ctx.createImageData = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    ctx.putImageData = im => { ctx.__lastImage = im; };
    ctx.getImageData = (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    ctx.measureText = t => ({ width: String(t || '').length * 6 });
    return ctx;
  }

  function mkEl(tag, id) {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id: id || '',
      name: '',
      value: '',
      textContent: '',
      innerText: '',
      innerHTML: '',
      hidden: false,
      disabled: false,
      width: 300,
      height: 150,
      files: [],
      style: {},
      dataset: {},
      className: '',
      children: [],
      classList: {
        __s: new Set(),
        add(...a) { a.forEach(x => this.__s.add(x)); },
        remove(...a) { a.forEach(x => this.__s.delete(x)); },
        toggle(x, f) { const has = this.__s.has(x); const want = f === undefined ? !has : !!f; want ? this.__s.add(x) : this.__s.delete(x); return want; },
        contains(x) { return this.__s.has(x); }
      },
      setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
      addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
      appendChild(c) { this.children.push(c); return c; },
      append(...c) { this.children.push(...c); },
      replaceChildren(...c) { this.children = c; },
      insertBefore(c) { this.children.push(c); return c; },
      remove() {}, focus() {}, blur() {}, click() {},
      setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture() { return false; },
      querySelector() { return null; }, querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 500, bottom: 500, width: 500, height: 500, x: 0, y: 0 }; },
      getContext() { if (!this.__ctx) this.__ctx = mkCtx(id || tag || 'canvas'); return this.__ctx; }
    };
    return el;
  }

  function get(id) {
    if (!els.has(id)) els.set(id, mkEl('div', id));
    return els.get(id);
  }

  globalThis.__get = get;
  globalThis.__mkEl = mkEl;

  globalThis.document = {
    getElementById: get,
    createElement: tag => mkEl(tag, ''),
    createTextNode: t => ({ textContent: String(t) }),
    querySelector: () => get('__first'),
    querySelectorAll: () => [],
    addEventListener() {},
    body: get('body'),
    documentElement: get('html'),
    hidden: false
  };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    onload: null,
    location: { href: 'file:///test.html' }
  };
  globalThis.matchMedia = globalThis.window.matchMedia;
  globalThis.navigator = { maxTouchPoints: 0, userAgent: 'quickjs-test' };
  globalThis.performance = { now: () => 0 };
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  // 타이머: 실제 시간 대신 «테스트가 직접 돌린다»(__runTimers).
  const timers = new Map();
  let timerId = 1;
  globalThis.__timers = timers;
  globalThis.setTimeout = (fn, ms) => { const id = timerId++; timers.set(id, { fn, ms, repeat: false }); return id; };
  globalThis.clearTimeout = (id) => { timers.delete(id); };
  globalThis.setInterval = (fn, ms) => { const id = timerId++; timers.set(id, { fn, ms, repeat: true }); return id; };
  globalThis.clearInterval = (id) => { timers.delete(id); };
  globalThis.__runTimers = (times) => {
    let ran = 0;
    for (let i = 0; i < (times || 1); i++) {
      for (const [id, t] of Array.from(timers)) {
        if (!t.repeat) timers.delete(id);
        t.fn();
        ran++;
      }
    }
    return ran;
  };
  globalThis.alert = msg => { globalThis.__alerts.push(String(msg)); };
  globalThis.confirm = () => true;
  globalThis.prompt = () => null;
  globalThis.atob = s => {
    // 실제 디코딩 대신 같은 길이의 NUL 문자열을 돌려준다(내장 기본 맵은 육지만 검사).
    const str = String(s);
    const pad = (str.match(/=+$/) || [''])[0].length;
    return '\u0000'.repeat(Math.floor(str.length * 3 / 4) - pad);
  };
  globalThis.btoa = s => String(s);
  globalThis.Blob = function () {};
  globalThis.URL = { createObjectURL: () => 'blob:stub', revokeObjectURL() {} };
  globalThis.FileReader = function () { this.readAsText = () => {}; this.readAsDataURL = () => {}; };
  globalThis.Image = function () {};
})();
