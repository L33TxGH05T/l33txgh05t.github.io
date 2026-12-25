(() => {
  'use strict';
  const get = s => document.querySelector(s);
  const all = s => [...document.querySelectorAll(s)];
  const root = document.documentElement;
  const chapters = all('main section');
  const rail = all('.track a');
  const menu = all('.chapter-links a');
  const cue = get('.explore');
  const counter = get('.current');
  const sound = get('.sound');
  const audio = get('#ambience');
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const motion = get('.motion');
  const scene = window.portfolioScene;
  const copies = chapters.map(el => el.querySelector('.copy'));
  let points = [], current = -1, scheduled = false;
  let moving = !preference.matches;
  let pauseSound = false;

  function setMotion(value) {
    moving = value;
    root.classList.toggle('quiet', !moving);
    root.classList.toggle('motion-opt-in', moving && preference.matches);
    motion.setAttribute('aria-pressed', String(moving));
    motion.querySelector('span').textContent = moving ? 'on' : 'off';
    scene?.motion(moving);
    update();
  }

  function select(n) {
    if (current === n) return;
    current = n;
    counter.textContent = String(n+1).padStart(2,'0');
    rail.forEach((a, i) => {
      a.classList.toggle('covered', i < n);
      for(const item of [a, menu[i]]) {
        if(i === n) item.setAttribute('aria-current','location');
        else item.removeAttribute('aria-current');
      }
    });
    const last = n === chapters.length-1;
    cue.href = '#' + chapters[last ? 0 : n+1].id;
    cue.querySelector('.cue').textContent = last ? 'Back to top' : 'Scroll to explore';
    cue.querySelector('.mouse').hidden = last;
  }

  function update() {
    scheduled = false;
    if (!points.length) return;
    const y = Math.max(0, window.scrollY);
    let i = 0;
    while(i < points.length-1 && y >= points[i+1] - .5) i++;
    // A chapter taller than the viewport remains readable until its last screen.
    const travel = points[i+1] - points[i];
    const distance = Math.min(window.innerHeight, travel);
    const part = i === points.length-1 ? 0 : Math.min(1, Math.max(0, (y - points[i+1] + distance)/distance));
    const p = i + part;
    select(Math.round(p));
    copies.forEach((copy, idx) => {
      const delta = p - idx;
      const visibility = moving ? 1-Math.min(1,Math.max(0, (Math.abs(delta)-.12)*2.4)) : 1;
      copy.style.opacity = visibility;
      copy.style.transform = moving && Math.abs(delta) < .99 ? 'translate3d(0,' + delta * 27 + 'vh,0)' : '';
      copy.style.pointerEvents = visibility < .45 ? 'none' : '';
    });
    scene?.progress(moving ? p : Math.round(p));
  }

  function resize() {
    points = chapters.map(section => section.offsetTop);
    scene?.resize();
    update();
  }
  window.addEventListener('scroll', () => {
    if (!scheduled) {scheduled = true; requestAnimationFrame(update);}
  }, {passive:true});
  window.addEventListener('resize', resize);
  window.addEventListener('pageshow',resize);
  if ('ResizeObserver' in window) {
    const layout = new ResizeObserver(resize);
    chapters.forEach(el => layout.observe(el));
  }
  motion.addEventListener('click', () => setMotion(!moving));
  preference.addEventListener('change', event => setMotion(!event.matches));
  setMotion(moving);
  resize();

  all('[data-dialog]').forEach(button => {
    const dialog = document.getElementById(button.dataset.dialog);
    button.addEventListener('click', () => {
      dialog.showModal();
      dialog.scrollTop = 0;
      root.classList.add('modal-open');
      button.setAttribute('aria-expanded','true');
      scene?.suspend(true);
    });
    dialog.addEventListener('close', () => {
      root.classList.remove('modal-open');
      button.setAttribute('aria-expanded','false');
      scene?.suspend(false);
    });
    dialog.querySelector('.close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', e => {
      if(e.target === dialog && e.clientX < dialog.getBoundingClientRect().left) dialog.close();
      if(e.target.closest('a[href^="#"]')) {
        root.classList.remove('modal-open');
        dialog.close();
      }
    });
  });

  // Section shortcuts complement native scrolling, swiping and anchor links.
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || get('dialog[open]')) return;
    if (!['ArrowDown','ArrowUp','PageDown','PageUp','Home','End'].includes(e.key)) return;
    const next = e.key.endsWith('Down');
    const rect = chapters[current].getBoundingClientRect();
    if(e.key !== 'Home' && e.key !== 'End' &&
       ((next && rect.top < 1 && rect.bottom > innerHeight + 3) ||
        (!next && rect.top < -3 && rect.bottom >= innerHeight - 1))) return;
    e.preventDefault();
    let idx = current + (next ? 1 : -1);
    if (e.key === 'Home') idx = 0;
    if (e.key === 'End') idx = chapters.length-1;
    chapters[idx]?.scrollIntoView({block:'start'});
  });

  function reflectAudio() {
    const playing = !audio.paused;
    sound.setAttribute('aria-pressed',String(playing));
    get('.sound-label span').textContent = playing ? 'on' : 'off';
  }
  async function play() {
    try{
      audio.volume = .4;
      await audio.play();
    } catch(err){
      if(err.name !== 'AbortError') {
        get('#audio-status').textContent = 'Ambient sound unavailable';
        get('.sound-label span').textContent = 'unavailable';
      }
    }
  }
  sound.addEventListener('click', () => audio.paused ? play() : audio.pause());
  audio.addEventListener('play', reflectAudio);
  audio.addEventListener('pause', reflectAudio);
  document.addEventListener('visibilitychange', () => {
    if(document.hidden) {
      pauseSound = !audio.paused;
      audio.pause();
    } else if(pauseSound) {
      pauseSound = false;
      play();
    }
  });

  let clearNotice;
  get('.clipboard').addEventListener('click', async () => {
    const a = get('.email-line a');
    const notice = get('.notice');
    let result = 'Email copied';
    try {
      await navigator.clipboard.writeText(a.textContent);
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(a);
      selection.removeAllRanges();
      selection.addRange(range);
      try {
        if(!document.execCommand('copy')) throw new Error('Manual copy required');
        selection.removeAllRanges();
      } catch { result = 'Select and copy the address'; }
    }
    notice.textContent = result;
    clearTimeout(clearNotice);
    clearNotice = setTimeout(() => notice.textContent = '', 2600);
  });
})();
