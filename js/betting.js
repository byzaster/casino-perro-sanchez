(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const {
    RED_NUMBERS,
    getNumberColor,
    formatCompactChip,
    formatEuro
  } = App.Constants;

  /**
   * Construye y gestiona el tapete interactivo, los hotspots internos (caballos, calles, cuadros),
   * el apilado de fichas y su recuperación instantánea.
   */
  class BettingTable {
    constructor(containerEl, tooltipEl, callbacks) {
      this.container = containerEl;
      this.tooltip = tooltipEl;
      this.callbacks = callbacks; // { onPlace(spot), onRemove(spot) }

      this.spots = new Map(); // id -> { id, label, numbers, element, amount, chips: [] }
      this.numberCells = new Map(); // 0..36 -> HTMLElement
      this.hotspots = []; // { id, label, numbers, element, anchorFn }

      this.buildTable();
      this.setupHotspots();
      this.setupResize();
    }

    registerSpot(id, label, numbers, element) {
      const spot = {
        id,
        label,
        numbers,
        element,
        amount: 0,
        chips: []
      };
      this.spots.set(id, spot);

      element.addEventListener('mouseenter', (e) => {
        this.highlightNumbers(numbers);
        this.showTooltip(spot, e);
      });
      element.addEventListener('mousemove', (e) => this.moveTooltip(e));
      element.addEventListener('mouseleave', () => {
        this.clearHighlight();
        this.hideTooltip();
      });

      element.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onInteract(spot, 'left');
      });

      element.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onInteract(spot, 'right');
      });

      return spot;
    }

    buildTable() {
      this.container.innerHTML = '';

      // 1. Casilla 0
      const zeroEl = document.createElement('div');
      zeroEl.className = 'bet-cell num-green';
      zeroEl.textContent = '0';
      this.container.appendChild(zeroEl);
      this.numberCells.set(0, zeroEl);
      this.registerSpot('straight-0', 'Pleno 0', [0], zeroEl);

      // 2. Cuadrícula 1..36 (12 columnas x 3 filas)
      for (let col = 0; col < 12; col++) {
        for (let row = 0; row < 3; row++) {
          // row 0 -> 3,6,9... ; row 1 -> 2,5,8... ; row 2 -> 1,4,7...
          const num = col * 3 + (3 - row);
          const color = getNumberColor(num);
          const cell = document.createElement('div');
          cell.className = `bet-cell num-${color}`;
          cell.style.gridColumn = String(col + 2);
          cell.style.gridRow = String(row + 1);
          cell.textContent = String(num);
          this.container.appendChild(cell);
          this.numberCells.set(num, cell);
          this.registerSpot(`straight-${num}`, `Pleno ${num}`, [num], cell);
        }
      }

      // 3. Columnas 2:1
      for (let row = 0; row < 3; row++) {
        const modTarget = 3 - row; // row 0 -> 3 (mod 0), row 1 -> 2, row 2 -> 1
        const nums = [];
        for (let col = 0; col < 12; col++) {
          nums.push(col * 3 + modTarget);
        }
        const colCell = document.createElement('div');
        colCell.className = 'bet-cell outside-cell';
        colCell.style.gridColumn = '14';
        colCell.style.gridRow = String(row + 1);
        colCell.textContent = '2:1';
        this.container.appendChild(colCell);
        this.registerSpot(`col-${modTarget}`, `Columna ${modTarget} (2:1)`, nums, colCell);
      }

      // 4. Docenas
      const dozens = [
        { id: 'dozen-1', label: '1ª Docena (1–12)', text: '1ª 12', start: 1, end: 12, colStart: 2 },
        { id: 'dozen-2', label: '2ª Docena (13–24)', text: '2ª 12', start: 13, end: 24, colStart: 6 },
        { id: 'dozen-3', label: '3ª Docena (25–36)', text: '3ª 12', start: 25, end: 36, colStart: 10 }
      ];
      dozens.forEach((d) => {
        const nums = [];
        for (let n = d.start; n <= d.end; n++) nums.push(n);
        const el = document.createElement('div');
        el.className = 'bet-cell outside-cell';
        el.style.gridColumn = `${d.colStart} / span 4`;
        el.style.gridRow = '4';
        el.textContent = d.text;
        this.container.appendChild(el);
        this.registerSpot(d.id, d.label, nums, el);
      });

      // 5. Suertes sencillas (1:1)
      const all1to36 = Array.from({ length: 36 }, (_, i) => i + 1);
      const outsideDefs = [
        {
          id: 'low',
          label: 'Falta (1–18)',
          text: '1–18',
          colStart: 2,
          cls: 'outside-cell',
          nums: all1to36.filter((n) => n <= 18)
        },
        {
          id: 'even',
          label: 'Par',
          text: 'PAR',
          colStart: 4,
          cls: 'outside-cell',
          nums: all1to36.filter((n) => n % 2 === 0)
        },
        {
          id: 'red',
          label: 'Rojo',
          text: 'ROJO',
          colStart: 6,
          cls: 'outside-cell outside-red',
          nums: all1to36.filter((n) => RED_NUMBERS.has(n))
        },
        {
          id: 'black',
          label: 'Negro',
          text: 'NEGRO',
          colStart: 8,
          cls: 'outside-cell outside-black',
          nums: all1to36.filter((n) => !RED_NUMBERS.has(n))
        },
        {
          id: 'odd',
          label: 'Impar',
          text: 'IMPAR',
          colStart: 10,
          cls: 'outside-cell',
          nums: all1to36.filter((n) => n % 2 === 1)
        },
        {
          id: 'high',
          label: 'Pasa (19–36)',
          text: '19–36',
          colStart: 12,
          cls: 'outside-cell',
          nums: all1to36.filter((n) => n >= 19)
        }
      ];

      outsideDefs.forEach((def) => {
        const el = document.createElement('div');
        el.className = `bet-cell ${def.cls}`;
        el.style.gridColumn = `${def.colStart} / span 2`;
        el.style.gridRow = '5';
        el.textContent = def.text;
        this.container.appendChild(el);
        this.registerSpot(def.id, def.label, def.nums, el);
      });
    }

    createHotspot(id, label, numbers, anchorFn) {
      const el = document.createElement('div');
      el.className = 'hotspot';
      this.container.appendChild(el);
      this.registerSpot(id, label, numbers, el);
      this.hotspots.push({ el, anchorFn });
    }

    setupHotspots() {
      // Caballos con el 0 (0-1, 0-2, 0-3)
      [1, 2, 3].forEach((n) => {
        this.createHotspot(`split-0-${n}`, `Caballo 0/${n}`, [0, n], () => {
          const c = this.numberCells.get(n);
          return { x: c.offsetLeft - 1.5, y: c.offsetTop + c.offsetHeight / 2, w: 12, h: 18 };
        });
      });

      // Caballos horizontales (entre columna col y col+1)
      for (let col = 0; col < 11; col++) {
        for (let row = 0; row < 3; row++) {
          const a = col * 3 + (3 - row);
          const b = a + 3;
          this.createHotspot(`split-h-${a}-${b}`, `Caballo ${a}/${b}`, [a, b], () => {
            const ca = this.numberCells.get(a);
            const cb = this.numberCells.get(b);
            return {
              x: (ca.offsetLeft + ca.offsetWidth + cb.offsetLeft) / 2,
              y: ca.offsetTop + ca.offsetHeight / 2,
              w: 12,
              h: 20
            };
          });
        }
      }

      // Caballos verticales (dentro de la misma columna)
      for (let col = 0; col < 12; col++) {
        for (let row = 0; row < 2; row++) {
          const topNum = col * 3 + (3 - row);
          const botNum = topNum - 1;
          this.createHotspot(`split-v-${botNum}-${topNum}`, `Caballo ${botNum}/${topNum}`, [botNum, topNum], () => {
            const ct = this.numberCells.get(topNum);
            const cb = this.numberCells.get(botNum);
            return {
              x: ct.offsetLeft + ct.offsetWidth / 2,
              y: (ct.offsetTop + ct.offsetHeight + cb.offsetTop) / 2,
              w: 20,
              h: 11
            };
          });
        }
      }

      // Cuadros (4 números)
      for (let col = 0; col < 11; col++) {
        for (let row = 0; row < 2; row++) {
          const tl = col * 3 + (3 - row);
          const bl = tl - 1;
          const tr = tl + 3;
          const br = bl + 3;
          const nums = [bl, tl, br, tr];
          this.createHotspot(`corner-${bl}-${tr}`, `Cuadro ${bl}/${tl}/${br}/${tr}`, nums, () => {
            const ctl = this.numberCells.get(tl);
            const cbr = this.numberCells.get(br);
            return {
              x: (ctl.offsetLeft + ctl.offsetWidth + cbr.offsetLeft) / 2,
              y: (ctl.offsetTop + ctl.offsetHeight + cbr.offsetTop) / 2,
              w: 14,
              h: 14
            };
          });
        }
      }

      // Calles (3 números en columna)
      for (let col = 0; col < 12; col++) {
        const n1 = col * 3 + 1;
        const n2 = n1 + 1;
        const n3 = n1 + 2;
        this.createHotspot(`street-${n1}`, `Calle ${n1}-${n2}-${n3}`, [n1, n2, n3], () => {
          const c1 = this.numberCells.get(n1);
          return {
            x: c1.offsetLeft + c1.offsetWidth / 2,
            y: c1.offsetTop + c1.offsetHeight + 1.5,
            w: 22,
            h: 11
          };
        });
      }
    }

    repositionHotspots() {
      this.hotspots.forEach(({ el, anchorFn }) => {
        const pos = anchorFn();
        el.style.left = `${pos.x - pos.w / 2}px`;
        el.style.top = `${pos.y - pos.h / 2}px`;
        el.style.width = `${pos.w}px`;
        el.style.height = `${pos.h}px`;
      });
    }

    setupResize() {
      const update = () => this.repositionHotspots();
      requestAnimationFrame(update);
      if (global.ResizeObserver) {
        this.resizeObserver = new ResizeObserver(update);
        this.resizeObserver.observe(this.container);
      } else {
        global.addEventListener('resize', update);
      }
    }

    highlightNumbers(numbers) {
      this.clearHighlight();
      numbers.forEach((n) => {
        const cell = this.numberCells.get(n);
        if (cell) cell.classList.add('covered-highlight');
      });
    }

    clearHighlight() {
      this.numberCells.forEach((cell) => cell.classList.remove('covered-highlight'));
    }

    markWinningNumber(num) {
      this.clearWinningMark();
      if (num === null || num === undefined) return;
      const cell = this.numberCells.get(num);
      if (cell) cell.classList.add('winning-number');
    }

    clearWinningMark() {
      this.numberCells.forEach((cell) => cell.classList.remove('winning-number'));
    }

    showTooltip(spot, event) {
      const isGreenZero = spot.id === 'straight-0' || (spot.numbers.length === 1 && spot.numbers[0] === 0);
      const payoutTxt = isGreenZero ? 'Multiplica x500' : `Paga ${36 / spot.numbers.length - 1}:1`;
      const currentTxt = spot.amount > 0 ? ` • Apostado: ${formatEuro(spot.amount)}` : '';
      this.tooltip.textContent = `${spot.label} • ${payoutTxt}${currentTxt}`;
      this.tooltip.classList.remove('hidden');
      this.moveTooltip(event);
    }

    moveTooltip(event) {
      const offset = 14;
      const x = Math.min(global.innerWidth - 240, event.clientX + offset);
      const y = Math.max(10, event.clientY - 34);
      this.tooltip.style.left = `${x}px`;
      this.tooltip.style.top = `${y}px`;
    }

    hideTooltip() {
      this.tooltip.classList.add('hidden');
    }

    getChipTierClass(amount) {
      if (amount >= 1000) return 'tier-1000';
      if (amount >= 500) return 'tier-500';
      if (amount >= 100) return 'tier-100';
      if (amount >= 25) return 'tier-25';
      if (amount >= 5) return 'tier-5';
      return 'tier-1';
    }

    renderSpotChip(spot) {
      const existing = spot.element.querySelector('.chip-stack');
      if (spot.amount <= 0) {
        if (existing) existing.remove();
        return;
      }

      const stackEl = existing || document.createElement('div');
      stackEl.className = `chip-stack ${this.getChipTierClass(spot.amount)}`;
      stackEl.textContent = formatCompactChip(spot.amount);
      if (!existing) spot.element.appendChild(stackEl);
    }

    addChip(spotId, value) {
      const spot = this.spots.get(spotId);
      if (!spot) return false;
      spot.chips.push(value);
      spot.amount += value;
      this.renderSpotChip(spot);
      return true;
    }

    removeTopChip(spotId) {
      const spot = this.spots.get(spotId);
      if (!spot || spot.amount <= 0) return 0;

      const removed = spot.chips.length > 0 ? spot.chips.pop() : spot.amount;
      spot.amount = Math.max(0, spot.amount - removed);
      this.renderSpotChip(spot);
      return removed;
    }

    clearAll() {
      let refunded = 0;
      this.spots.forEach((spot) => {
        if (spot.amount > 0) {
          refunded += spot.amount;
          spot.amount = 0;
          spot.chips = [];
          this.renderSpotChip(spot);
        }
      });
      return refunded;
    }

    syncSharedBets(sharedBets = {}) {
      this.spots.forEach((spot) => {
        const nextAmt = Math.max(0, Math.floor(Number(sharedBets[spot.id]) || 0));
        if (spot.amount !== nextAmt) {
          spot.amount = nextAmt;
          spot.chips = nextAmt > 0 ? [nextAmt] : [];
          this.renderSpotChip(spot);
        }
      });
    }

    getTotalBet() {
      let sum = 0;
      this.spots.forEach((spot) => {
        sum += spot.amount;
      });
      return sum;
    }

    snapshotBets() {
      const list = [];
      this.spots.forEach((spot) => {
        if (spot.amount > 0) {
          list.push({
            id: spot.id,
            amount: spot.amount,
            chips: [...spot.chips]
          });
        }
      });
      return list;
    }

    calculatePayout(winningNumber) {
      let totalReturn = 0;
      this.spots.forEach((spot) => {
        if (spot.amount > 0 && spot.numbers.includes(winningNumber)) {
          const isGreenZero = spot.id === 'straight-0' || (spot.numbers.length === 1 && spot.numbers[0] === 0);
          totalReturn += isGreenZero ? spot.amount * 500 : spot.amount * (36 / spot.numbers.length);
        }
      });
      return Math.round(totalReturn);
    }
  }

  App.BettingTable = BettingTable;
})(window);
