/**
 * ====================================================================
 * EINK GAMES — SHARED HELPERS (ES5 COMPLIANT FOR KINDLE E-INK)
 * Used by the mini games (Xiangqi, Caro, Go, Tic-tac-toe, Sudoku,
 * Minesweeper). Provides:
 *   - GridView: absolutely positioned grid with incremental DOM patching
 *     (only cells whose HTML/class changed are touched => partial refresh)
 *   - Fast touch input delegation (same approach as chess-board.js)
 *   - Generic modal (setup forms, game over, stats)
 *   - LocalStorage save-game & per-game statistics
 * No animations, no transitions, no Web Workers.
 * ====================================================================
 */

(function (root) {
    'use strict';

    var PREFIX = 'einkchess_game_';

    function now() {
        return Date.now ? Date.now() : new Date().getTime();
    }

    function t(key, params) {
        if (root.ChessI18n) return root.ChessI18n.t(key, params);
        return key;
    }

    function storeGet(key, def) {
        if (root.ChessStorage) return root.ChessStorage.get(key, def);
        try {
            var v = localStorage.getItem(key);
            return v !== null ? JSON.parse(v) : def;
        } catch (e) {
            return def;
        }
    }

    function storeSet(key, val) {
        if (root.ChessStorage) return root.ChessStorage.set(key, val);
        try {
            localStorage.setItem(key, JSON.stringify(val));
            return true;
        } catch (e) {
            return false;
        }
    }

    function storeDel(key) {
        if (root.ChessStorage) return root.ChessStorage.remove(key);
        try {
            localStorage.removeItem(key);
        } catch (e) { }
        return true;
    }

    function byId(id) {
        return document.getElementById(id);
    }

    // ------------------------------------------------------------------
    // Fast input delegation (mirrors chess-board.js onFastInput logic):
    // react on touchstart/mousedown immediately, throttle 120ms and drop
    // the delayed synthetic click (700ms) that old Kindle WebKit emits.
    // ------------------------------------------------------------------
    function bindTap(el, handler) {
        var lastFast = 0;

        function findCell(e) {
            var tgt = (e && (e.target || e.srcElement)) || null;
            while (tgt && tgt.getAttribute && (tgt.getAttribute('data-r') === null || tgt.getAttribute('data-c') === null)) {
                tgt = tgt.parentNode;
            }
            if (!tgt || !tgt.getAttribute) return null;
            var r = parseInt(tgt.getAttribute('data-r'), 10);
            var c = parseInt(tgt.getAttribute('data-c'), 10);
            if (isNaN(r) || isNaN(c)) return null;
            return { r: r, c: c };
        }

        function onFast(e) {
            var n = now();
            if (lastFast && n - lastFast < 120) {
                if (e && e.preventDefault) e.preventDefault();
                return false;
            }
            lastFast = n;
            if (e && e.preventDefault) e.preventDefault();
            var cell = findCell(e);
            if (cell) handler(cell.r, cell.c);
            return false;
        }

        function onClick(e) {
            var n = now();
            if (lastFast && n - lastFast < 700) return false;
            var cell = findCell(e);
            if (cell) handler(cell.r, cell.c);
            return false;
        }

        el.ontouchstart = onFast;
        el.onmousedown = onFast;
        el.onclick = onClick;
    }

    // ------------------------------------------------------------------
    // GridView
    //   kind 'square': cells are boxes with 1px grid borders (Sudoku, Caro…)
    //   kind 'point' : cells are centred on line intersections drawn by an
    //                  SVG background (Go, Xiangqi)
    // Positions are explicit pixels computed in JS (no % heights) to stay
    // reliable on old WebKit.
    // ------------------------------------------------------------------
    function GridView(container, opts) {
        this.container = container;
        this.rows = opts.rows;
        this.cols = opts.cols;
        this.kind = opts.kind || 'square';
        this.background = opts.background || null; // function(cellPx) -> svg markup
        this.extraClass = opts.className || '';
        this.cellBase = opts.cellBase || null; // function(r, c) -> extra static class
        this.cell = 0;
        this.cells = [];
        this.cacheHtml = [];
        this.cacheCls = [];
        this.baseCls = [];

        var wrap = document.createElement('div');
        wrap.className = 'gm-board gm-board-' + this.kind + (this.extraClass ? ' ' + this.extraClass : '');
        this.el = wrap;

        if (this.kind === 'point') {
            var bg = document.createElement('div');
            bg.className = 'gm-board-bg';
            wrap.appendChild(bg);
            this.bgEl = bg;
        }

        for (var r = 0; r < this.rows; r++) {
            for (var c = 0; c < this.cols; c++) {
                var d = document.createElement('div');
                var base = 'gm-cell';
                if (this.kind === 'square') {
                    if (c === this.cols - 1) base += ' gm-last-c';
                    if (r === this.rows - 1) base += ' gm-last-r';
                }
                if (this.cellBase) {
                    var extra = this.cellBase(r, c);
                    if (extra) base += ' ' + extra;
                }
                d.className = base;
                d.setAttribute('data-r', r);
                d.setAttribute('data-c', c);
                wrap.appendChild(d);
                this.cells.push(d);
                this.cacheHtml.push('');
                this.cacheCls.push('');
                this.baseCls.push(base);
            }
        }

        container.innerHTML = '';
        container.appendChild(wrap);

        var self = this;
        bindTap(wrap, function (r, c) {
            if (self.onTap) self.onTap(r, c);
        });
    }

    GridView.prototype.layout = function (cell) {
        this.cell = cell;
        var w = this.cols * cell;
        var h = this.rows * cell;
        this.el.style.width = w + 'px';
        this.el.style.height = h + 'px';
        this.el.style.fontSize = Math.floor(cell * 0.6) + 'px';
        for (var i = 0; i < this.cells.length; i++) {
            var r = Math.floor(i / this.cols);
            var c = i % this.cols;
            var s = this.cells[i].style;
            s.left = (c * cell) + 'px';
            s.top = (r * cell) + 'px';
            s.width = cell + 'px';
            s.height = cell + 'px';
            s.lineHeight = cell + 'px';
        }
        if (this.bgEl && this.background) {
            this.bgEl.style.width = w + 'px';
            this.bgEl.style.height = h + 'px';
            this.bgEl.innerHTML = this.background(cell);
        }
    };

    // Incremental patch: only touch the DOM when content/class differs.
    GridView.prototype.set = function (r, c, html, cls) {
        var i = r * this.cols + c;
        var el = this.cells[i];
        if (!el) return;
        html = html || '';
        cls = cls || '';
        if (this.cacheHtml[i] !== html) {
            el.innerHTML = html;
            this.cacheHtml[i] = html;
        }
        if (this.cacheCls[i] !== cls) {
            el.className = this.baseCls[i] + (cls ? ' ' + cls : '');
            this.cacheCls[i] = cls;
        }
    };

    // ------------------------------------------------------------------
    // Layout: biggest cell size that fits the viewport without scrolling.
    // ------------------------------------------------------------------
    function measure(sel) {
        var el = document.querySelector(sel);
        return el ? el.offsetHeight : 0;
    }

    function fitCell(cols, rows, opts) {
        opts = opts || {};
        var winW = window.innerWidth || document.documentElement.clientWidth || 600;
        var winH = window.innerHeight || document.documentElement.clientHeight || 800;
        var used = measure('.header') + measure('#gm-status') + measure('#gm-actions') + measure('#gm-pad');
        var pad = opts.extraPx || 0;
        var availW = winW - 16 - pad;
        var availH = winH - used - 22 - pad;
        var cell = Math.floor(Math.min(availW / cols, availH / rows));
        if (opts.maxCell && cell > opts.maxCell) cell = opts.maxCell;
        if (cell < 20) cell = 20;

        var container = document.querySelector('.app-container');
        if (container) {
            var boardW = cell * cols + pad;
            container.style.maxWidth = Math.max(boardW + 16, Math.min(winW, 520)) + 'px';
            container.style.width = '100%';
        }
        return cell;
    }

    // Re-layout on resize / rotation (after ChessStorage's own handler).
    function onResize(fn) {
        var timer = null;
        function run() {
            if (timer) clearTimeout(timer);
            timer = setTimeout(fn, 300);
        }
        if (window.addEventListener) {
            window.addEventListener('resize', run);
            window.addEventListener('orientationchange', run);
        }
    }

    // ------------------------------------------------------------------
    // Modal (single reusable overlay created on demand)
    // ------------------------------------------------------------------
    var modalState = null;

    function ensureModal() {
        var ov = byId('gm-modal');
        if (ov) return ov;
        ov = document.createElement('div');
        ov.id = 'gm-modal';
        ov.className = 'modal-overlay';
        ov.innerHTML = '<div class="modal-box">' +
            '<div class="modal-title" id="gm-modal-title"></div>' +
            '<div class="modal-body" id="gm-modal-body"></div>' +
            '<div class="modal-footer gm-modal-footer" id="gm-modal-footer"></div>' +
            '</div>';
        ov.onclick = function (e) {
            var tgt = e.target || e.srcElement;
            if (tgt === ov && modalState && modalState.dismissable !== false) closeModal();
        };
        document.body.appendChild(ov);
        return ov;
    }

    /**
     * opts: { title, body (html), buttons: [{label, primary, onClick, keepOpen}],
     *         dismissable (default true), onBodyClick(target) }
     */
    function openModal(opts) {
        var ov = ensureModal();
        modalState = opts;
        byId('gm-modal-title').innerHTML = opts.title || '';
        var body = byId('gm-modal-body');
        body.innerHTML = opts.body || '';
        body.onclick = opts.onBodyClick ? function (e) {
            opts.onBodyClick(e.target || e.srcElement);
        } : null;

        var footer = byId('gm-modal-footer');
        footer.innerHTML = '';
        var btns = opts.buttons || [{ label: t('donate.btn_close') }];
        var table = document.createElement('div');
        table.className = 'gm-btn-row';
        for (var i = 0; i < btns.length; i++) {
            (function (b) {
                var cellEl = document.createElement('div');
                cellEl.className = 'gm-btn-row-cell';
                var btn = document.createElement('button');
                btn.className = 'btn btn-block' + (b.primary ? ' btn-primary' : '');
                btn.innerHTML = b.label;
                btn.onclick = function () {
                    if (!b.keepOpen) closeModal();
                    if (b.onClick) b.onClick();
                };
                cellEl.appendChild(btn);
                table.appendChild(cellEl);
            })(btns[i]);
        }
        footer.appendChild(table);
        ov.className = 'modal-overlay active';
        ov.style.display = 'block';
    }

    function closeModal() {
        var ov = byId('gm-modal');
        if (ov) {
            ov.className = 'modal-overlay';
            ov.style.display = 'none';
        }
        modalState = null;
    }

    function isModalOpen() {
        return !!modalState;
    }

    /**
     * Setup form built from option groups. Re-renders its body on each pick.
     * cfg: { title, groups: [{id, label, options:[{v, label}], showIf(vals)}],
     *        values: {}, startLabel, onStart(vals), cancelable, extraBody(vals) }
     */
    function openSetup(cfg) {
        var vals = {};
        for (var k in cfg.values) {
            if (cfg.values.hasOwnProperty(k)) vals[k] = cfg.values[k];
        }

        function render() {
            var html = '';
            var n = 0;
            for (var i = 0; i < cfg.groups.length; i++) {
                var g = cfg.groups[i];
                if (g.showIf && !g.showIf(vals)) continue;
                n++;
                html += '<div class="gm-setup-label">' + n + '. ' + g.label + '</div>';
                var perRow = g.perRow || 3;
                for (var j = 0; j < g.options.length; j++) {
                    if (j % perRow === 0) html += (j ? '</div>' : '') + '<div class="btn-group gm-opt-row">';
                    var o = g.options[j];
                    html += '<div class="btn-group-item' + (String(vals[g.id]) === String(o.v) ? ' active' : '') +
                        '" data-g="' + g.id + '" data-v="' + o.v + '">' + o.label + '</div>';
                }
                html += '</div>';
            }
            if (cfg.extraBody) html += cfg.extraBody(vals);
            return html;
        }

        var buttons = [];
        if (cfg.cancelable) buttons.push({ label: t('game.btn_cancel') });
        buttons.push({
            label: cfg.startLabel || t('game.btn_start_game'),
            primary: true,
            onClick: function () {
                cfg.onStart(vals);
            }
        });

        openModal({
            title: cfg.title,
            body: render(),
            buttons: buttons,
            dismissable: !!cfg.cancelable,
            onBodyClick: function (tgt) {
                while (tgt && tgt.getAttribute && tgt.getAttribute('data-g') === null) tgt = tgt.parentNode;
                if (!tgt || !tgt.getAttribute) return;
                var gid = tgt.getAttribute('data-g');
                var v = tgt.getAttribute('data-v');
                // keep numeric values numeric
                vals[gid] = (/^-?\d+$/.test(v)) ? parseInt(v, 10) : v;
                byId('gm-modal-body').innerHTML = render();
            }
        });
    }

    // ------------------------------------------------------------------
    // Persistence: save game + statistics
    // ------------------------------------------------------------------
    function loadGame(id) {
        return storeGet(PREFIX + id + '_save', null);
    }

    function saveGame(id, state) {
        return storeSet(PREFIX + id + '_save', state);
    }

    function clearGame(id) {
        return storeDel(PREFIX + id + '_save');
    }

    function getPrefs(id, def) {
        var p = storeGet(PREFIX + id + '_prefs', null);
        if (!p) return def;
        for (var k in def) {
            if (def.hasOwnProperty(k) && typeof p[k] === 'undefined') p[k] = def[k];
        }
        return p;
    }

    function setPrefs(id, prefs) {
        return storeSet(PREFIX + id + '_prefs', prefs);
    }

    function getStats(id) {
        return storeGet(PREFIX + id + '_stats', {}) || {};
    }

    // Bump a counter: bucket e.g. 'bot_3' (level) or 'easy'; field e.g. 'w'.
    function addStat(id, bucket, field, amount) {
        var s = getStats(id);
        if (!s[bucket]) s[bucket] = {};
        s[bucket][field] = (s[bucket][field] || 0) + (amount || 1);
        storeSet(PREFIX + id + '_stats', s);
        return s;
    }

    // Keep the minimum (best time). Returns true if it is a new record.
    function addBest(id, bucket, field, value) {
        var s = getStats(id);
        if (!s[bucket]) s[bucket] = {};
        var old = s[bucket][field];
        var isNew = (typeof old !== 'number' || value < old);
        if (isNew) s[bucket][field] = value;
        storeSet(PREFIX + id + '_stats', s);
        return isNew;
    }

    function formatTime(sec) {
        sec = Math.max(0, Math.round(sec || 0));
        var m = Math.floor(sec / 60);
        var s = sec % 60;
        var h = Math.floor(m / 60);
        if (h > 0) {
            m = m % 60;
            return h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
        }
        return m + ':' + (s < 10 ? '0' : '') + s;
    }

    /**
     * Stats table for bot-vs-player board games.
     * levels: [{bucket, label}] ; reads w/l/d fields; plus pvp played count.
     */
    function botStatsHtml(id, levels) {
        var s = getStats(id);
        var html = '<table class="gm-stats-table"><tr><th>' + t('games.stats_level') + '</th><th>' +
            t('games.stats_win') + '</th><th>' + t('games.stats_loss') + '</th><th>' + t('games.stats_draw') + '</th></tr>';
        for (var i = 0; i < levels.length; i++) {
            var b = s[levels[i].bucket] || {};
            html += '<tr><td>' + levels[i].label + '</td><td>' + (b.w || 0) + '</td><td>' + (b.l || 0) + '</td><td>' + (b.d || 0) + '</td></tr>';
        }
        html += '</table>';
        var pvp = s.pvp || {};
        html += '<div class="gm-stats-note">' + t('games.stats_pvp_played', { n: pvp.played || 0 }) + '</div>';
        return html;
    }

    /**
     * Stats table for single-player puzzles (Sudoku, Minesweeper).
     * levels: [{bucket, label}] ; fields played / won / best (seconds).
     */
    function puzzleStatsHtml(id, levels) {
        var s = getStats(id);
        var html = '<table class="gm-stats-table"><tr><th>' + t('games.stats_level') + '</th><th>' +
            t('games.stats_played') + '</th><th>' + t('games.stats_won') + '</th><th>' + t('games.stats_best') + '</th></tr>';
        for (var i = 0; i < levels.length; i++) {
            var b = s[levels[i].bucket] || {};
            html += '<tr><td>' + levels[i].label + '</td><td>' + (b.played || 0) + '</td><td>' + (b.won || 0) +
                '</td><td>' + (typeof b.best === 'number' ? formatTime(b.best) : '—') + '</td></tr>';
        }
        html += '</table>';
        return html;
    }

    // ------------------------------------------------------------------
    // Active-time clock (no live on-screen timer: a ticking display would
    // refresh the e-ink panel every second). Paused while the page is hidden.
    // ------------------------------------------------------------------
    function Clock(initialSec) {
        this.base = initialSec || 0;
        this.startedAt = 0;
    }
    Clock.prototype.start = function () {
        if (!this.startedAt) this.startedAt = now();
    };
    Clock.prototype.stop = function () {
        if (this.startedAt) {
            this.base += (now() - this.startedAt) / 1000;
            this.startedAt = 0;
        }
    };
    Clock.prototype.seconds = function () {
        return this.base + (this.startedAt ? (now() - this.startedAt) / 1000 : 0);
    };

    // Call fn when the page is being hidden/left (save state, pause clocks).
    function onLeave(fn) {
        if (!window.addEventListener) return;
        window.addEventListener('pagehide', fn);
        window.addEventListener('beforeunload', fn);
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) fn();
        });
    }

    function onReturn(fn) {
        if (!document.addEventListener) return;
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) fn();
        });
    }

    // Let the e-ink panel paint the "thinking…" status before blocking AI work.
    function later(fn, ms) {
        return setTimeout(fn, typeof ms === 'number' ? ms : 80);
    }

    function setText(id, html) {
        var el = byId(id);
        if (el && el.innerHTML !== html) el.innerHTML = html;
    }

    // Common page bootstrap: i18n, page view ping, safe single init.
    function boot(pageName, initFn) {
        var done = false;
        function run() {
            if (done) return;
            done = true;
            try {
                if (root.ChessI18n) root.ChessI18n.init();
                if (root.ChessBackend && root.ChessBackend.sendPing) {
                    root.ChessBackend.sendPing('pageview', '/' + pageName);
                }
            } catch (e) { }
            initFn();
        }
        if (document.readyState === 'complete' || document.readyState === 'interactive') {
            run();
        } else {
            if (window.addEventListener) window.addEventListener('DOMContentLoaded', run);
            window.onload = run;
        }
    }

    function shuffle(arr, rnd) {
        rnd = rnd || Math.random;
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(rnd() * (i + 1));
            var tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    // Crisp monochrome SVG marks shared by several games.
    var SVG = {
        x: function (sw) {
            return '<svg class="gm-svg" viewBox="0 0 100 100" width="70%" height="70%"><path d="M18 18 L82 82 M82 18 L18 82" stroke="currentColor" stroke-width="' + (sw || 13) + '" stroke-linecap="square" fill="none"/></svg>';
        },
        o: function (sw) {
            return '<svg class="gm-svg" viewBox="0 0 100 100" width="70%" height="70%"><circle cx="50" cy="50" r="33" stroke="currentColor" stroke-width="' + (sw || 12) + '" fill="none"/></svg>';
        },
        flag: '<svg class="gm-svg" viewBox="0 0 100 100" width="62%" height="62%"><path d="M30 12 V88" stroke="#000" stroke-width="9" fill="none"/><path d="M34 14 L80 32 L34 50 Z" fill="#000"/><path d="M18 88 H62" stroke="#000" stroke-width="9"/></svg>',
        mine: function (fill) {
            fill = fill || '#000';
            return '<svg class="gm-svg" viewBox="0 0 100 100" width="66%" height="66%"><path d="M50 10 V90 M10 50 H90 M22 22 L78 78 M78 22 L22 78" stroke="' + fill + '" stroke-width="8"/><circle cx="50" cy="50" r="26" fill="' + fill + '"/></svg>';
        }
    };

    var EinkGames = {
        t: t,
        now: now,
        byId: byId,
        bindTap: bindTap,
        GridView: GridView,
        fitCell: fitCell,
        onResize: onResize,
        openModal: openModal,
        closeModal: closeModal,
        isModalOpen: isModalOpen,
        openSetup: openSetup,
        loadGame: loadGame,
        saveGame: saveGame,
        clearGame: clearGame,
        getPrefs: getPrefs,
        setPrefs: setPrefs,
        getStats: getStats,
        addStat: addStat,
        addBest: addBest,
        formatTime: formatTime,
        botStatsHtml: botStatsHtml,
        puzzleStatsHtml: puzzleStatsHtml,
        Clock: Clock,
        onLeave: onLeave,
        onReturn: onReturn,
        later: later,
        setText: setText,
        boot: boot,
        shuffle: shuffle,
        SVG: SVG
    };

    root.EinkGames = EinkGames;

})(typeof window !== 'undefined' ? window : this);
