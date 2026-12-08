const SUIT_GLOW = {
  hearts: '#ffac72', clubs: '#c4e58c', spades: '#a3e4ff', diamonds: '#e4c4ff'
};
const FLIGHT_EASING = 'cubic-bezier(.22,.65,.25,1)';
const prefersReducedMotion = () => globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

function center(rect) {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

export class TableCardMotion {
  origins = new Map();
  active = new Map();
  tableCards = new Set();
  tableId;
  layer;

  capture(root, ids) {
    if (prefersReducedMotion()) return;
    const expires = globalThis.performance.now() + 30_000;
    const bounds = root.getBoundingClientRect();
    const scaleX = bounds.width / root.offsetWidth;
    const scaleY = bounds.height / root.offsetHeight;
    for (const card of root.querySelectorAll('.ace-hand-cards .ace-card')) {
      if (!ids.includes(card.dataset.cardId)) continue;
      const face = card.querySelector('.ace-card-face');
      this.origins.set(card.dataset.cardId, {
        ...center(face.getBoundingClientRect()), expires,
        width: face.offsetWidth * scaleX, height: face.offsetHeight * scaleY,
        angle: parseFloat(card.style.getPropertyValue('--ace-turn')) || 0
      });
    }
  }

  forget(ids) {
    for (const id of ids) this.origins.delete(id);
  }

  clear() {
    for (const animation of this.active.values()) animation.cancel();
    this.layer?.remove();
    this.layer = undefined;
    this.origins.clear();
    this.active.clear();
    this.tableCards.clear();
    this.tableId = undefined;
  }

  render(root, tableId) {
    const list = root.querySelector('.ace-table-cards');
    const cards = [...list?.querySelectorAll('.ace-card') ?? []];
    if (this.tableId !== undefined && this.tableId !== tableId) this.clear();
    const previous = this.tableId === tableId ? this.tableCards : new Set(cards.map(card => card.dataset.cardId));
    this.tableId = tableId;
    this.tableCards = new Set(cards.map(card => card.dataset.cardId));

    const now = globalThis.performance.now();
    for (const [id, origin] of this.origins) {
      if (origin.expires < now) this.origins.delete(id);
    }
    if (!list?.clientWidth || prefersReducedMotion()) return;

    const viewport = list.getBoundingClientRect();
    const arrivals = [];
    for (const card of cards) {
      const id = card.dataset.cardId;
      const face = card.querySelector('.ace-card-face');
      if (this.active.has(id)) {
        face.classList.add('ace-in-flight');
        continue;
      }
      const origin = this.origins.get(id);
      this.origins.delete(id);
      if (!origin && previous.has(id)) continue;
      const rect = face.getBoundingClientRect();
      if (rect.left >= viewport.right || rect.right <= viewport.left) continue;
      arrivals.push({ id, face, rect, origin, color: SUIT_GLOW[card.dataset.cardSuit] ?? '#fff0aa' });
    }
    if (!arrivals.length) return;

    if (!this.layer?.isConnected) {
      this.layer = document.createElement('div');
      this.layer.className = 'ace-card-motion';
      this.layer.setAttribute('aria-hidden', 'true');
      root.append(this.layer);
    }
    const bounds = this.layer.getBoundingClientRect();
    const scaleX = this.layer.offsetWidth / bounds.width;
    const scaleY = this.layer.offsetHeight / bounds.height;
    arrivals.slice(-5).forEach(({ id, face, rect, origin, color }, index) => {
      const slot = center(rect);
      this.fly(root, id, face, {
        x: (slot.x - bounds.left) * scaleX, y: (slot.y - bounds.top) * scaleY,
        width: rect.width * scaleX, height: rect.height * scaleY, color,
        fromX: origin ? (origin.x - slot.x) * scaleX : 0,
        fromY: origin ? (origin.y - slot.y) * scaleY : -12,
        fromWidth: origin ? origin.width / rect.width : 1.07,
        fromHeight: origin ? origin.height / rect.height : 1.07,
        angle: origin?.angle ?? -7,
        trail: Boolean(origin),
        duration: origin ? 340 : 160,
        delay: index * 42
      });
    });
  }

  fly(root, id, face, flight) {
    const { x, y, width, height, color, fromX, fromY, fromWidth, fromHeight, angle, trail, duration, delay } = flight;
    const card = document.createElement('div');
    card.className = 'ace-card ace-flying-card';
    card.classList.toggle('ace-flying-trail', trail);
    const art = document.createElement('div');
    art.className = 'ace-card-face';
    art.append(...[...face.children].map(element => element.cloneNode(true)));
    card.append(art);
    card.style.cssText = `left:${x}px; top:${y}px; width:${width}px; height:${height}px; --ace-spark:${color}`;
    this.layer.append(card);
    face.classList.add('ace-in-flight');
    const animation = card.animate([
      { transform: `translate(-50%, -50%) translate(${fromX}px, ${fromY}px) rotate(${angle}deg) scale(${fromWidth}, ${fromHeight})`, easing: FLIGHT_EASING },
      { transform: `translate(-50%, -50%) translate(${fromX * .16 + Math.sign(angle) * 12}px, ${fromY * .14}px) rotate(${angle * -.5}deg) scale(1.05)`, offset: .7 },
      { transform: 'translate(-50%, -50%) scale(1.03, .94)', offset: .9 },
      { transform: 'translate(-50%, -50%) scale(1)' }
    ], { duration, delay, fill: 'backwards' });

    this.active.set(id, animation);
    const finish = landed => {
      card.remove();
      if (this.active.get(id) !== animation) return;
      this.active.delete(id);
      root.querySelector(`.ace-table-cards [data-card-id="${globalThis.CSS.escape(id)}"] .ace-card-face`)?.classList.remove('ace-in-flight');
      if (landed) this.burst(x, y, width, color);
    };
    void animation.finished.then(() => finish(true), () => finish(false));
  }

  burst(x, y, width, color) {
    const burst = document.createElement('div');
    burst.className = 'ace-card-burst';
    burst.style.cssText = `left:${x}px; top:${y}px; width:${width}px; --ace-spark:${color}`;
    this.layer.append(burst);
    for (let index = 0; index < 8; index++) {
      const angle = index * Math.PI / 4;
      const distance = width * (index % 2 ? .82 : .64);
      const spark = document.createElement('i');
      spark.className = 'ace-card-spark';
      spark.style.setProperty('--ace-spark-x', `${Math.cos(angle) * distance}px`);
      spark.style.setProperty('--ace-spark-y', `${Math.sin(angle) * distance}px`);
      burst.append(spark);
    }
    burst.addEventListener('animationend', event => {
      if (event.target === burst) burst.remove();
    });
  }
}
