(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});

  /**
   * Secuencia oficial exacta de la Ruleta Europea (37 casillas en sentido horario).
   */
  const EUROPEAN_SEQUENCE = [
    0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
    5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26
  ];

  const RED_NUMBERS = new Set([
    1, 3, 5, 7, 9, 12, 14, 16, 18,
    19, 21, 23, 25, 27, 30, 32, 34, 36
  ]);

  function getNumberColor(num) {
    if (num === 0) return 'green';
    return RED_NUMBERS.has(num) ? 'red' : 'black';
  }

  function getNumberColorLabel(num) {
    const color = getNumberColor(num);
    if (color === 'green') return 'Verde';
    return color === 'red' ? 'Rojo' : 'Negro';
  }

  function formatNumber(num) {
    const rounded = Math.round(num);
    const sign = rounded < 0 ? '-' : '';
    const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${sign}${digits}`;
  }

  function formatEuro(num) {
    return `${formatNumber(num)} €`;
  }

  function formatCompactChip(num) {
    if (num >= 1000000) return `${(num / 1000000).toFixed(num % 1000000 === 0 ? 0 : 1)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(num % 1000 === 0 ? 0 : 1)}K`;
    return String(num);
  }

  function cryptoRandomInt(maxExclusive) {
    if (global.crypto && global.crypto.getRandomValues) {
      const array = new Uint32Array(1);
      const limit = Math.floor(0xffffffff / maxExclusive) * maxExclusive;
      let rand;
      do {
        global.crypto.getRandomValues(array);
        rand = array[0];
      } while (rand >= limit);
      return rand % maxExclusive;
    }
    return Math.floor(Math.random() * maxExclusive);
  }

  App.Constants = {
    EUROPEAN_SEQUENCE,
    RED_NUMBERS,
    STORAGE_KEY: 'casino_royale_roulette_v1',
    DEFAULT_BALANCE: 1000,
    BONUS_AMOUNT: 5000,
    BONUS_COOLDOWN_MS: 5 * 60 * 1000,
    MAX_BONUS_CLAIMS: 25,
    getNumberColor,
    getNumberColorLabel,
    formatNumber,
    formatEuro,
    formatCompactChip,
    cryptoRandomInt
  };
})(window);
