/**
 * ====================================================================
 * MINESWEEPER ENGINE (ES5)
 * State is a plain JSON-serialisable object (saved to localStorage):
 *   { rows, cols, mines, placed, mine:[0|1], open:[0|1], flag:[0|1],
 *     boom: index|-1 }
 * The first revealed cell (and its neighbours when possible) is always
 * safe: mines are placed lazily on the first dig.
 * ====================================================================
 */

(function (root) {
    'use strict';

    function zeros(n) {
        var a = [];
        for (var i = 0; i < n; i++) a.push(0);
        return a;
    }

    function create(rows, cols, mines) {
        var n = rows * cols;
        return {
            rows: rows,
            cols: cols,
            mines: Math.min(mines, n - 1),
            placed: false,
            mine: zeros(n),
            open: zeros(n),
            flag: zeros(n),
            boom: -1
        };
    }

    function neighbors(st, idx) {
        var r = (idx / st.cols) | 0;
        var c = idx % st.cols;
        var out = [];
        for (var dr = -1; dr <= 1; dr++) {
            for (var dc = -1; dc <= 1; dc++) {
                if (!dr && !dc) continue;
                var rr = r + dr;
                var cc = c + dc;
                if (rr >= 0 && cc >= 0 && rr < st.rows && cc < st.cols) out.push(rr * st.cols + cc);
            }
        }
        return out;
    }

    function placeMines(st, safeIdx, rnd) {
        rnd = rnd || Math.random;
        var n = st.rows * st.cols;
        var banned = {};
        banned[safeIdx] = true;
        var nb = neighbors(st, safeIdx);
        // keep a 3x3 opening when the board has room for it
        if (n - (nb.length + 1) >= st.mines) {
            for (var i = 0; i < nb.length; i++) banned[nb[i]] = true;
        }
        var pool = [];
        for (var j = 0; j < n; j++) if (!banned[j]) pool.push(j);
        for (var k = pool.length - 1; k > 0; k--) {
            var x = Math.floor(rnd() * (k + 1));
            var tmp = pool[k];
            pool[k] = pool[x];
            pool[x] = tmp;
        }
        for (var m = 0; m < st.mines && m < pool.length; m++) st.mine[pool[m]] = 1;
        st.placed = true;
    }

    function count(st, idx) {
        var nb = neighbors(st, idx);
        var n = 0;
        for (var i = 0; i < nb.length; i++) n += st.mine[nb[i]];
        return n;
    }

    function flagsAround(st, idx) {
        var nb = neighbors(st, idx);
        var n = 0;
        for (var i = 0; i < nb.length; i++) n += st.flag[nb[i]];
        return n;
    }

    /**
     * Dig a cell. Returns { boom: bool, opened: [indices] }.
     * Zero cells flood-open their neighbours.
     */
    function reveal(st, idx, rnd) {
        var res = { boom: false, opened: [] };
        if (st.open[idx] || st.flag[idx]) return res;
        if (!st.placed) placeMines(st, idx, rnd);
        if (st.mine[idx]) {
            st.open[idx] = 1;
            st.boom = idx;
            res.boom = true;
            res.opened.push(idx);
            return res;
        }
        var stack = [idx];
        while (stack.length) {
            var i = stack.pop();
            if (st.open[i] || st.flag[i]) continue;
            st.open[i] = 1;
            res.opened.push(i);
            if (count(st, i) === 0) {
                var nb = neighbors(st, i);
                for (var k = 0; k < nb.length; k++) {
                    if (!st.open[nb[k]] && !st.mine[nb[k]]) stack.push(nb[k]);
                }
            }
        }
        return res;
    }

    /** Tap on an opened number whose flags are all placed: open the rest. */
    function chord(st, idx, rnd) {
        var res = { boom: false, opened: [] };
        if (!st.open[idx]) return res;
        var n = count(st, idx);
        if (!n || flagsAround(st, idx) !== n) return res;
        var nb = neighbors(st, idx);
        for (var i = 0; i < nb.length; i++) {
            if (st.open[nb[i]] || st.flag[nb[i]]) continue;
            var r = reveal(st, nb[i], rnd);
            for (var k = 0; k < r.opened.length; k++) res.opened.push(r.opened[k]);
            if (r.boom) res.boom = true;
        }
        return res;
    }

    function toggleFlag(st, idx) {
        if (st.open[idx]) return false;
        st.flag[idx] = st.flag[idx] ? 0 : 1;
        return true;
    }

    function flagCount(st) {
        var n = 0;
        for (var i = 0; i < st.flag.length; i++) n += st.flag[i];
        return n;
    }

    function isWon(st) {
        if (!st.placed || st.boom >= 0) return false;
        for (var i = 0; i < st.mine.length; i++) {
            if (!st.mine[i] && !st.open[i]) return false;
        }
        return true;
    }

    var LEVELS = {
        easy: { rows: 9, cols: 9, mines: 10 },
        medium: { rows: 12, cols: 11, mines: 22 },
        hard: { rows: 14, cols: 11, mines: 32 }
    };

    var Minesweeper = {
        LEVELS: LEVELS,
        create: create,
        neighbors: neighbors,
        placeMines: placeMines,
        count: count,
        flagsAround: flagsAround,
        reveal: reveal,
        chord: chord,
        toggleFlag: toggleFlag,
        flagCount: flagCount,
        isWon: isWon
    };

    root.Minesweeper = Minesweeper;
    if (typeof module !== 'undefined' && module.exports) module.exports = Minesweeper;

})(typeof window !== 'undefined' ? window : this);
