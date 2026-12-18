(function (global) {
  'use strict';

  const App = (global.RouletteApp = global.RouletteApp || {});
  const THEME_STORAGE_KEY = 'casino_royale_themes_v1';

  /**
   * 10 entornos completos de mesa (fieltro, iluminación de estudio, barandilla y acento).
   */
  const TABLE_THEMES = [
    {
      id: 'esmeralda',
      name: '1. Esmeralda Clásico',
      feltLight: '#19734f',
      feltMid: '#0b442d',
      feltDark: '#062619',
      stageCenter: '#133b2c',
      stageMid: '#08181a',
      railTop: '#632911',
      railMid: '#3b1607',
      railBot: '#1a0802',
      accent: '#f5d77f',
      swatch: 'linear-gradient(135deg, #19734f, #062619)'
    },
    {
      id: 'montecarlo',
      name: '2. Monte Carlo Azul',
      feltLight: '#185b8a',
      feltMid: '#0d3657',
      feltDark: '#071d31',
      stageCenter: '#113454',
      stageMid: '#071422',
      railTop: '#563119',
      railMid: '#311a0c',
      railBot: '#140a04',
      accent: '#f5d77f',
      swatch: 'linear-gradient(135deg, #185b8a, #071d31)'
    },
    {
      id: 'vegas-carmesi',
      name: '3. Las Vegas Carmesí',
      feltLight: '#8c1d30',
      feltMid: '#58101d',
      feltDark: '#2e070e',
      stageCenter: '#4d111d',
      stageMid: '#19080c',
      railTop: '#2b2f38',
      railMid: '#15181e',
      railBot: '#090b0f',
      accent: '#f5d77f',
      swatch: 'linear-gradient(135deg, #8c1d30, #2e070e)'
    },
    {
      id: 'obsidiana-vip',
      name: '4. Obsidiana VIP',
      feltLight: '#28313d',
      feltMid: '#151a22',
      feltDark: '#0b0e13',
      stageCenter: '#1f2630',
      stageMid: '#0c0f14',
      railTop: '#8f6c1e',
      railMid: '#4f3a0c',
      railBot: '#211805',
      accent: '#ffe394',
      swatch: 'linear-gradient(135deg, #2c3542, #0b0e13)'
    },
    {
      id: 'purpura-imperial',
      name: '5. Púrpura Imperial',
      feltLight: '#5c247a',
      feltMid: '#38134d',
      feltDark: '#1c0829',
      stageCenter: '#3d1554',
      stageMid: '#14081e',
      railTop: '#3e2420',
      railMid: '#241311',
      railBot: '#100706',
      accent: '#f7c8a0',
      swatch: 'linear-gradient(135deg, #6c2a8f, #1c0829)'
    },
    {
      id: 'turquesa-caribe',
      name: '6. Turquesa Caribe',
      feltLight: '#137c7e',
      feltMid: '#0a4c50',
      feltDark: '#05282b',
      stageCenter: '#0f4c52',
      stageMid: '#071b1e',
      railTop: '#6e4522',
      railMid: '#422710',
      railBot: '#1e1005',
      accent: '#a7f3d0',
      swatch: 'linear-gradient(135deg, #137c7e, #05282b)'
    },
    {
      id: 'zafiro-neon',
      name: '7. Zafiro Neón',
      feltLight: '#1c3b7a',
      feltMid: '#0f204a',
      feltDark: '#070f26',
      stageCenter: '#132757',
      stageMid: '#070c1d',
      railTop: '#164e63',
      railMid: '#0c2c38',
      railBot: '#06151c',
      accent: '#38bdf8',
      swatch: 'linear-gradient(135deg, #2563eb, #070f26)'
    },
    {
      id: 'bronce-antiguo',
      name: '8. Bronce Antiguo',
      feltLight: '#4e5d2c',
      feltMid: '#2e3818',
      feltDark: '#171d0b',
      stageCenter: '#363d1b',
      stageMid: '#13160a',
      railTop: '#71431b',
      railMid: '#45270d',
      railBot: '#211205',
      accent: '#fcd34d',
      swatch: 'linear-gradient(135deg, #5c6e34, #171d0b)'
    },
    {
      id: 'rojo-dragon',
      name: '9. Rojo Dragón',
      feltLight: '#9e2618',
      feltMid: '#5e140c',
      feltDark: '#2c0804',
      stageCenter: '#59160e',
      stageMid: '#1c0705',
      railTop: '#3d1908',
      railMid: '#220c03',
      railBot: '#100501',
      accent: '#fbbf24',
      swatch: 'linear-gradient(135deg, #b82e1d, #2c0804)'
    },
    {
      id: 'artico-platino',
      name: '10. Ártico Platino',
      feltLight: '#365169',
      feltMid: '#1e2f3f',
      feltDark: '#0f1822',
      stageCenter: '#24384a',
      stageMid: '#0d151d',
      railTop: '#475569',
      railMid: '#293442',
      railBot: '#141a22',
      accent: '#e2e8f0',
      swatch: 'linear-gradient(135deg, #476885, #0f1822)'
    }
  ];

  /**
   * 10 estilos visuales de reverso y detalle de cartas.
   */
  const CARD_THEMES = [
    {
      id: 'azul-real',
      name: '1. Azul Real Dorado',
      bgA: '#1b3a5c',
      bgB: '#0d1d31',
      border: 'rgba(245, 215, 127, 0.72)',
      ink: '#f5d77f',
      pattern: 'rgba(245, 215, 127, 0.09)',
      faceTint: '#ffffff',
      swatch: 'linear-gradient(135deg, #1b3a5c, #0d1d31)'
    },
    {
      id: 'carmesi-imperial',
      name: '2. Carmesí Imperial',
      bgA: '#8b1628',
      bgB: '#420912',
      border: 'rgba(245, 215, 127, 0.75)',
      ink: '#f5d77f',
      pattern: 'rgba(245, 215, 127, 0.1)',
      faceTint: '#fff9f9',
      swatch: 'linear-gradient(135deg, #8b1628, #420912)'
    },
    {
      id: 'esmeralda-casino',
      name: '3. Esmeralda Casino',
      bgA: '#126344',
      bgB: '#062c1d',
      border: 'rgba(245, 215, 127, 0.72)',
      ink: '#f5d77f',
      pattern: 'rgba(245, 215, 127, 0.09)',
      faceTint: '#f7fffb',
      swatch: 'linear-gradient(135deg, #126344, #062c1d)'
    },
    {
      id: 'obsidiana-oro',
      name: '4. Obsidiana Oro',
      bgA: '#1d222b',
      bgB: '#090b0f',
      border: 'rgba(255, 224, 125, 0.85)',
      ink: '#ffe07d',
      pattern: 'rgba(255, 224, 125, 0.11)',
      faceTint: '#ffffff',
      swatch: 'linear-gradient(135deg, #272d38, #090b0f)'
    },
    {
      id: 'purpura-mistico',
      name: '5. Púrpura Místico',
      bgA: '#5b2182',
      bgB: '#260b38',
      border: 'rgba(226, 232, 240, 0.65)',
      ink: '#e9d5ff',
      pattern: 'rgba(233, 213, 255, 0.1)',
      faceTint: '#fcfaff',
      swatch: 'linear-gradient(135deg, #5b2182, #260b38)'
    },
    {
      id: 'cian-cyber',
      name: '6. Cian Cibernético',
      bgA: '#0f394c',
      bgB: '#071822',
      border: 'rgba(56, 189, 248, 0.8)',
      ink: '#38bdf8',
      pattern: 'rgba(56, 189, 248, 0.11)',
      faceTint: '#f4fbff',
      swatch: 'linear-gradient(135deg, #0f4c64, #071822)'
    },
    {
      id: 'burdeos-clasico',
      name: '7. Burdeos Clásico',
      bgA: '#641b2e',
      bgB: '#2d0a14',
      border: 'rgba(248, 232, 200, 0.72)',
      ink: '#f8e8c8',
      pattern: 'rgba(248, 232, 200, 0.08)',
      faceTint: '#fffbf5',
      swatch: 'linear-gradient(135deg, #641b2e, #2d0a14)'
    },
    {
      id: 'plata-platino',
      name: '8. Plata Platino',
      bgA: '#475569',
      bgB: '#1e293b',
      border: 'rgba(241, 245, 249, 0.8)',
      ink: '#f1f5f9',
      pattern: 'rgba(255, 255, 255, 0.1)',
      faceTint: '#f8fafc',
      swatch: 'linear-gradient(135deg, #64748b, #1e293b)'
    },
    {
      id: 'ambar-fuego',
      name: '9. Ámbar Fuego',
      bgA: '#9a3412',
      bgB: '#431407',
      border: 'rgba(253, 224, 71, 0.78)',
      ink: '#fde047',
      pattern: 'rgba(253, 224, 71, 0.1)',
      faceTint: '#fffcf5',
      swatch: 'linear-gradient(135deg, #c2410c, #431407)'
    },
    {
      id: 'marfil-vip',
      name: '10. Marfil Dorado VIP',
      bgA: '#f5efe0',
      bgB: '#d6c8a8',
      border: 'rgba(161, 118, 24, 0.85)',
      ink: '#78520b',
      pattern: 'rgba(161, 118, 24, 0.11)',
      faceTint: '#fffdf7',
      swatch: 'linear-gradient(135deg, #f5efe0, #d6c8a8)'
    }
  ];

  class ThemeManager {
    constructor() {
      this.tableId = TABLE_THEMES[0].id;
      this.cardId = CARD_THEMES[0].id;
      this.fourColorDeck = true;
      this.load();
      this.apply();
    }

    load() {
      try {
        const raw = localStorage.getItem(THEME_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (TABLE_THEMES.some((t) => t.id === parsed.tableId)) this.tableId = parsed.tableId;
          if (CARD_THEMES.some((c) => c.id === parsed.cardId)) this.cardId = parsed.cardId;
          if (typeof parsed.fourColorDeck === 'boolean') this.fourColorDeck = parsed.fourColorDeck;
        }
      } catch (_) {}
    }

    save() {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({
          tableId: this.tableId,
          cardId: this.cardId,
          fourColorDeck: this.fourColorDeck
        }));
      } catch (_) {}
    }

    getTableTheme() {
      return TABLE_THEMES.find((t) => t.id === this.tableId) || TABLE_THEMES[0];
    }

    getCardTheme() {
      return CARD_THEMES.find((c) => c.id === this.cardId) || CARD_THEMES[0];
    }

    setTableTheme(id) {
      if (!TABLE_THEMES.some((t) => t.id === id)) return;
      this.tableId = id;
      this.save();
      this.apply();
    }

    setCardTheme(id) {
      if (!CARD_THEMES.some((c) => c.id === id)) return;
      this.cardId = id;
      this.save();
      this.apply();
    }

    setFourColorDeck(enabled) {
      this.fourColorDeck = Boolean(enabled);
      this.save();
      this.apply();
      return this.fourColorDeck;
    }

    toggleFourColorDeck() {
      return this.setFourColorDeck(!this.fourColorDeck);
    }

    apply() {
      const t = this.getTableTheme();
      const c = this.getCardTheme();
      const root = document.documentElement.style;
      document.documentElement.dataset.fourColor = this.fourColorDeck ? 'true' : 'false';

      root.setProperty('--felt-light', t.feltLight);
      root.setProperty('--felt-mid', t.feltMid);
      root.setProperty('--felt-dark', t.feltDark);
      root.setProperty('--stage-center', t.stageCenter);
      root.setProperty('--stage-mid', t.stageMid);
      root.setProperty('--rail-top', t.railTop);
      root.setProperty('--rail-mid', t.railMid);
      root.setProperty('--rail-bot', t.railBot);
      root.setProperty('--theme-accent', t.accent);

      root.setProperty('--card-back-a', c.bgA);
      root.setProperty('--card-back-b', c.bgB);
      root.setProperty('--card-back-border', c.border);
      root.setProperty('--card-back-ink', c.ink);
      root.setProperty('--card-back-pattern', c.pattern);
      root.setProperty('--card-face-bg', c.faceTint);
    }
  }

  App.TABLE_THEMES = TABLE_THEMES;
  App.CARD_THEMES = CARD_THEMES;
  App.Themes = new ThemeManager();
})(window);
