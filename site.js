// ── 十字光标：平时是小十字，移到图片上拉成通长的线（像 CAD 的十字光标）──
(() => {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const xh = document.createElement('div');
  xh.className = 'xh';
  xh.setAttribute('aria-hidden', 'true');
  document.body.appendChild(xh);
  addEventListener('mousemove', (e) => {
    document.documentElement.classList.add('has-xh');
    xh.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    xh.classList.toggle('wide', e.target.tagName === 'IMG' || e.target.tagName === 'VIDEO');
  });
  document.addEventListener('mouseleave', () => document.documentElement.classList.remove('has-xh'));
})();

// ── 首页散点悬停：渲染图按自己的比例展开，面积大致相等，以当前屏幕为画框；其余小图淡出 ──
(() => {
  const field = document.querySelector('.field');
  const reveal = field && field.querySelector('.reveal');
  if (!reveal || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const img = reveal.querySelector('img');
  const marks = [...field.querySelectorAll('.mark')];
  const AREA = 0.3;    // 展开图占一屏面积的比例
  const PAD = 32, CAP = 34;
  const TOP = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--top')) || 80;
  marks.forEach((m) => { new Image().src = m.dataset.img; });   // 预加载

  function open(m) {
    const ar = parseFloat(m.dataset.ar) || 1.5;
    const F = field.getBoundingClientRect(), M = m.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = innerHeight - TOP;
    let h = Math.sqrt(AREA * vw * vh / ar);
    h = Math.min(h, vh - PAD - CAP);
    let w = Math.min(h * ar, vw - PAD * 2); h = w / ar;
    const mx = M.left + M.width / 2, my = M.top + M.height / 2;
    const x = Math.max(PAD, Math.min(vw - PAD - w, mx - w / 2)) - F.left;
    const y = Math.max(TOP + PAD / 2, Math.min(innerHeight - PAD / 2 - h - CAP, my - h / 2)) - F.top;
    const cx = mx - F.left, cy = my - F.top;
    img.style.aspectRatio = ar;
    img.src = m.dataset.img;
    reveal.querySelector('.t').textContent = m.dataset.title;
    reveal.querySelector('.y').textContent = m.dataset.year;
    Object.assign(reveal.style, { left: x + 'px', top: y + 'px', width: w + 'px', transition: 'none',
      clipPath: `circle(0px at ${cx - x}px ${cy - y}px)`, opacity: 0 });
    reveal.getBoundingClientRect();
    reveal.style.transition = '';
    reveal.style.opacity = 1;
    reveal.style.clipPath = `circle(${Math.hypot(w, h + CAP)}px at ${cx - x}px ${cy - y}px)`;
    field.classList.add('has-hover'); m.classList.add('on');
  }
  function close(m) {
    reveal.style.opacity = 0;
    field.classList.remove('has-hover'); m.classList.remove('on');
  }
  // 不要太敏感：鼠标在图上停住 DWELL 毫秒才展开；滚动中、以及停止滚动后 QUIET 毫秒内都不展开
  const DWELL = 350, QUIET = 250;
  let timer = 0, quietUntil = 0, shown = null;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  const arm = (m) => {
    if (shown === m || timer || performance.now() < quietUntil) return;
    timer = setTimeout(() => { timer = 0; shown = m; open(m); }, DWELL);
  };
  const calm = () => { quietUntil = performance.now() + QUIET; cancel(); };
  addEventListener('wheel', calm, { passive: true });
  addEventListener('scroll', calm, { passive: true });
  marks.forEach((m) => {
    m.addEventListener('mousemove', () => arm(m));   // 页面滚到鼠标底下不算，鼠标真动了才开始计时
    m.addEventListener('mouseleave', () => { cancel(); if (shown === m) { shown = null; close(m); } });
  });
})();

// ── 首页视频：随滚动推进，播完这一屏才放手（只有放了 assets/home.mp4 才会出现）──
(() => {
  const wrap = document.querySelector('.hero-scroll');
  const v = wrap && wrap.querySelector('video');
  if (!v || matchMedia('(max-width: 800px)').matches) return;
  v.pause();
  const tick = () => {
    if (!v.duration) return;
    const r = wrap.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, -r.top / (r.height - innerHeight)));
    const t = p * (v.duration - 0.05);
    if (Math.abs(v.currentTime - t) > 0.03) v.currentTime = t;
  };
  addEventListener('scroll', tick, { passive: true });
  addEventListener('resize', tick);
  v.addEventListener('loadedmetadata', tick);
  tick();
})();

// ── 首页开场：往下滚，头像在正中一笔一笔画出来（往回滚就倒着擦掉），名字跟着写出，再一起飞进左上角落位 ──
(() => {
  const intro = document.querySelector('.intro');
  const head = document.querySelector('.top .name');
  if (!intro || !head) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { intro.classList.add('still'); return; }
  const root = document.documentElement;
  const stage = intro.querySelector('.intro-stage');
  const art = intro.querySelector('.intro-art'), name = intro.querySelector('.intro-name span');
  const hint = intro.querySelector('.intro-hint'), tag = name.parentNode;
  const works = intro.nextElementSibling && intro.nextElementSibling.classList.contains('field') ? intro.nextElementSibling : null;
  const sig = head.querySelector('.sig');
  const text = [...head.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
  const lines = [...intro.querySelectorAll('mask path')];
  root.classList.add('intro-js');

  // 每笔占的滚动距离：按长度的 0.8 次方分（长笔别太拖），笔和笔之间留一点抬笔的空
  const len = lines.map((l) => l.getTotalLength());
  const PAUSE = 14;
  let acc = 0;
  const seg = len.map((l) => { const a = acc, b = acc + Math.pow(l, 0.8); acc = b + PAUSE; return [a, b]; });
  const total = acc - PAUSE;
  lines.forEach((l, i) => { l.style.strokeDasharray = `${len[i]} ${len[i] + 1000}`; });

  // 时间轴（占开场滚动的比例）：Scroll 淡出、名字从正中落到下方 → 逐笔画 → 停一下 → 飞到左上角
  const T = { hint: [0, 0.025], lead: [0.015, 0.12], draw: [0.12, 0.74], fly: [0.82, 1] };
  const S0 = 1.25;   // 一打开名字放大这么多倍，落下去时缩回正常大小
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const span = (p, [a, b]) => clamp((p - a) / (b - a));
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // 起点（在画纸里的位置）和终点（左上角）各量一次；尺寸变了再量
  let A, N, L;
  const box = (r, o) => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
  function measure() {
    art.style.transform = tag.style.transform = '';
    const o = stage.getBoundingClientRect();
    const rg = document.createRange(); rg.selectNodeContents(text);
    const r = rg.getBoundingClientRect(), s = sig.getBoundingClientRect();
    const a0 = box(art.getBoundingClientRect(), o), n0 = box(name.getBoundingClientRect(), o);
    A = { ...a0, tx: s.left - a0.x, ty: s.top - a0.y, s: s.width / a0.w };
    N = { ...n0, tx: r.left - n0.x, ty: r.top - n0.y, s: r.height / n0.h };
    // 开场时名字 + Scroll 这一组在画纸正中
    const gap = Math.max(18, o.height * 0.03), hh = hint.offsetHeight;
    const top = (o.height - (n0.h * S0 + gap + hh)) / 2;
    L = { tx: -n0.w * (S0 - 1) / 2, ty: top - n0.y };
    hint.style.top = top + n0.h * S0 + gap + 'px';
  }
  // 像镜头往左上角拉远：头像按比例缩，位移跟着缩小的进度走；名字横向、纵向都稍晚一步，绕在头像右下方落位，不会压到脸上
  const fly = (el, M, gx, gy, s) => {
    el.style.transform = gx > 0 ? `translate(${M.tx * gx}px, ${M.ty * gy}px) scale(${s})` : '';
  };

  function render(p) {
    hint.style.opacity = 1 - span(p, T.hint);
    const d = span(p, T.draw) * total;
    lines.forEach((l, i) => {
      const k = clamp((d - seg[i][0]) / (seg[i][1] - seg[i][0]));
      l.style.visibility = k > 0 ? 'visible' : 'hidden';     // 没开始的笔连圆头都别露
      l.style.strokeDashoffset = len[i] * (1 - k);
    });
    const f = ease(span(p, T.fly));
    const sa = Math.pow(A.s, f), g = (1 - sa) / (1 - A.s);
    fly(art, A, g, g, sa);
    // 作品跟在飞起的名字后面一起上来：名字还剩多少路，作品就往下多让多少，永远在名字下面，落位时正好离顶栏一小段
    // （位移加在每张图本身上，不加在整块上：整块一位移，图的正片叠底就失效，会露出白底）
    if (works) works.style.setProperty('--rise', f < 0.999 ? `${(-N.ty * (1 - g * g)).toFixed(1)}px` : '0px');
    if (g > 0) fly(tag, N, Math.pow(g, 1.5), g * g, 1 + (N.s - 1) * g);
    else {
      const q = 1 - ease(span(p, T.lead));
      tag.style.transform = q > 0 ? `translate(${L.tx * q}px, ${L.ty * q}px) scale(${1 + (S0 - 1) * q})` : '';
    }
    root.classList.toggle('landed', f >= 0.999);
  }

  // 滚动是一格一格跳的，显示的进度追着目标走，画起来才顺
  let target = 0, shown = -1, raf = 0, done = false;
  const read = () => { const r = intro.getBoundingClientRect(); target = clamp(-r.top / (r.height - innerHeight)); };
  // 头像一落位，开场就收起来：整段开场从页面里拿掉，作品顶上来接替它的位置，画面不跳；
  // 之后往回滚到顶只有作品，头像不会再倒着擦掉。刷新页面从头再播。
  function lock() {
    done = true;
    removeEventListener('scroll', kick);
    removeEventListener('resize', resize);
    // past = 落位之后又往下滚了多少；作品在落位那一刻离顶的距离 = 现在的位置 + past
    const r = intro.getBoundingClientRect(), past = Math.max(0, -r.top - (r.height - innerHeight));
    const y0 = works ? works.getBoundingClientRect().top + past : 0;
    root.classList.add('intro-done');
    if (works) {
      works.style.removeProperty('--rise');
      works.style.marginTop = '0px';
      const d0 = works.getBoundingClientRect().top + scrollY;
      works.style.marginTop = ((y0 - d0) / innerHeight * 100).toFixed(3) + 'vh';
    }
    scrollTo(0, past);
  }
  function loop() {
    shown = shown < 0 ? target : shown + (target - shown) * 0.2;
    if (Math.abs(target - shown) < 0.0005) shown = target;
    render(shown);
    raf = shown === target ? 0 : requestAnimationFrame(loop);
    if (!raf && shown >= 1 && !done) lock();
  }
  const kick = () => { read(); if (!raf) raf = requestAnimationFrame(loop); };
  const resize = () => { measure(); shown = -1; kick(); };
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';   // 刷新回到顶上，开场重播
  addEventListener('scroll', kick, { passive: true });
  addEventListener('resize', resize);
  measure(); read(); shown = target; render(shown);
  if (shown >= 1) lock();
  if (document.fonts) document.fonts.ready.then(() => { if (!done) { measure(); render(shown); } });
})();
