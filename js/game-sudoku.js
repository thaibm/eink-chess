/**
 * ====================================================================
 * SUDOKU ENGINE (ES5) — solver, generator, grader, transforms
 *
 * Grids are arrays of 81 numbers (0 = empty), index = r * 9 + c.
 * Puzzles are shipped pre-generated in js/game-sudoku-bank.js (built by
 * scripts/build-sudoku-bank.js) because generating + uniqueness checking
 * on a Kindle would take several seconds. At runtime a bank puzzle is
 * randomised with validity-preserving symmetries (digit relabelling,
 * row/column swaps inside bands/stacks, band/stack swaps, transpose),
 * which keeps the unique solution and the difficulty.
 * ====================================================================
 */

(function (root) {
    'use strict';

    var ROW = [], COL = [], BOX = [], PEERS = [];
    (function () {
        for (var i = 0; i < 81; i++) {
            var r = (i / 9) | 0;
            var c = i % 9;
            ROW.push(r);
            COL.push(c);
            BOX.push(((r / 3) | 0) * 3 + ((c / 3) | 0));
        }
        for (var a = 0; a < 81; a++) {
            var list = [];
            for (var b = 0; b < 81; b++) {
                if (a !== b && (ROW[a] === ROW[b] || COL[a] === COL[b] || BOX[a] === BOX[b])) list.push(b);
            }
            PEERS.push(list);
        }
    })();

    function bitCount(x) {
        var n = 0;
        while (x) {
            x &= x - 1;
            n++;
        }
        return n;
    }

    function parse(str) {
        var g = [];
        for (var i = 0; i < 81; i++) {
            var ch = str.charAt(i);
            g.push(ch >= '1' && ch <= '9' ? ch.charCodeAt(0) - 48 : 0);
        }
        return g;
    }

    function stringify(g) {
        var s = '';
        for (var i = 0; i < 81; i++) s += g[i] ? String(g[i]) : '.';
        return s;
    }

    /**
     * Count solutions up to `limit` (default 2). Returns {count, solution}.
     * Bitmask backtracking with minimum-remaining-values heuristic.
     */
    function solve(grid, limit, rnd) {
        limit = limit || 2;
        var g = grid.slice();
        var rows = [0, 0, 0, 0, 0, 0, 0, 0, 0];
        var cols = [0, 0, 0, 0, 0, 0, 0, 0, 0];
        var boxes = [0, 0, 0, 0, 0, 0, 0, 0, 0];
        for (var i = 0; i < 81; i++) {
            if (g[i]) {
                var bit = 1 << g[i];
                if ((rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]) & bit) return { count: 0, solution: null };
                rows[ROW[i]] |= bit;
                cols[COL[i]] |= bit;
                boxes[BOX[i]] |= bit;
            }
        }
        var count = 0;
        var solution = null;

        function rec() {
            var best = -1;
            var bestMask = 0;
            var bestN = 10;
            for (var k = 0; k < 81; k++) {
                if (g[k]) continue;
                var mask = 0x3FE & ~(rows[ROW[k]] | cols[COL[k]] | boxes[BOX[k]]);
                var n = bitCount(mask);
                if (n < bestN) {
                    bestN = n;
                    best = k;
                    bestMask = mask;
                    if (n <= 1) break;
                }
            }
            if (best < 0) {
                count++;
                if (!solution) solution = g.slice();
                return count >= limit;
            }
            if (!bestMask) return false;
            var digits = [];
            for (var d = 1; d <= 9; d++) if (bestMask & (1 << d)) digits.push(d);
            if (rnd) {
                for (var x = digits.length - 1; x > 0; x--) {
                    var y = Math.floor(rnd() * (x + 1));
                    var tmp = digits[x];
                    digits[x] = digits[y];
                    digits[y] = tmp;
                }
            }
            for (var j = 0; j < digits.length; j++) {
                var bt = 1 << digits[j];
                g[best] = digits[j];
                rows[ROW[best]] |= bt;
                cols[COL[best]] |= bt;
                boxes[BOX[best]] |= bt;
                if (rec()) return true;
                rows[ROW[best]] &= ~bt;
                cols[COL[best]] &= ~bt;
                boxes[BOX[best]] &= ~bt;
                g[best] = 0;
            }
            return false;
        }
        rec();
        return { count: count, solution: solution };
    }

    function generateFull(rnd) {
        var empty = [];
        for (var i = 0; i < 81; i++) empty.push(0);
        return solve(empty, 1, rnd).solution;
    }

    /**
     * Logic grader: how far do naked + hidden singles get?
     * Returns { solved: bool, steps } — solved means no guessing needed.
     */
    function gradeSingles(grid) {
        var g = grid.slice();
        var steps = 0;
        var progress = true;
        while (progress) {
            progress = false;
            var cand = [];
            for (var i = 0; i < 81; i++) {
                if (g[i]) {
                    cand.push(0);
                    continue;
                }
                var used = 0;
                for (var p = 0; p < PEERS[i].length; p++) used |= 1 << g[PEERS[i][p]];
                cand.push(0x3FE & ~used);
            }
            // naked singles
            for (var a = 0; a < 81; a++) {
                if (!g[a] && bitCount(cand[a]) === 1) {
                    for (var d = 1; d <= 9; d++) {
                        if (cand[a] === (1 << d)) g[a] = d;
                    }
                    steps++;
                    progress = true;
                }
            }
            if (progress) continue;
            // hidden singles in rows, columns, boxes
            for (var unit = 0; unit < 27 && !progress; unit++) {
                for (var dg = 1; dg <= 9 && !progress; dg++) {
                    var where = -1;
                    var n = 0;
                    for (var k = 0; k < 81; k++) {
                        var inUnit = unit < 9 ? ROW[k] === unit : (unit < 18 ? COL[k] === unit - 9 : BOX[k] === unit - 18);
                        if (!inUnit) continue;
                        if (g[k] === dg) {
                            n = -100;
                            break;
                        }
                        if (!g[k] && (cand[k] & (1 << dg))) {
                            n++;
                            where = k;
                        }
                    }
                    if (n === 1) {
                        g[where] = dg;
                        steps++;
                        progress = true;
                    }
                }
            }
        }
        var solved = true;
        for (var z = 0; z < 81; z++) if (!g[z]) solved = false;
        return { solved: solved, steps: steps };
    }

    /** Remove clues (180° symmetric pairs) while the solution stays unique. */
    function makePuzzle(full, rnd, minGivens) {
        var g = full.slice();
        var order = [];
        for (var i = 0; i <= 40; i++) order.push(i);
        for (var x = order.length - 1; x > 0; x--) {
            var y = Math.floor(rnd() * (x + 1));
            var tmp = order[x];
            order[x] = order[y];
            order[y] = tmp;
        }
        var givens = 81;
        for (var k = 0; k < order.length; k++) {
            var a = order[k];
            var b = 80 - a;
            var need = a === b ? 1 : 2;
            if (givens - need < minGivens) continue;
            var va = g[a];
            var vb = g[b];
            g[a] = 0;
            g[b] = 0;
            if (solve(g, 2).count !== 1) {
                g[a] = va;
                g[b] = vb;
            } else {
                givens -= need;
            }
        }
        return g;
    }

    function countGivens(g) {
        var n = 0;
        for (var i = 0; i < 81; i++) if (g[i]) n++;
        return n;
    }

    // ------------------------------------------------------------------
    // Validity-preserving random transform of puzzle + solution.
    // ------------------------------------------------------------------
    function shuffled(arr, rnd) {
        var a = arr.slice();
        for (var i = a.length - 1; i > 0; i--) {
            var j = Math.floor(rnd() * (i + 1));
            var tmp = a[i];
            a[i] = a[j];
            a[j] = tmp;
        }
        return a;
    }

    function transform(puzzle, solution, rnd) {
        rnd = rnd || Math.random;
        var digits = shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9], rnd);
        var bands = shuffled([0, 1, 2], rnd);
        var stacks = shuffled([0, 1, 2], rnd);
        var rowMap = [];
        var colMap = [];
        for (var b = 0; b < 3; b++) {
            var inner = shuffled([0, 1, 2], rnd);
            for (var k = 0; k < 3; k++) rowMap.push(bands[b] * 3 + inner[k]);
            var inner2 = shuffled([0, 1, 2], rnd);
            for (var k2 = 0; k2 < 3; k2++) colMap.push(stacks[b] * 3 + inner2[k2]);
        }
        var transpose = rnd() < 0.5;
        var p = [];
        var s = [];
        for (var r = 0; r < 9; r++) {
            for (var c = 0; c < 9; c++) {
                var sr = rowMap[r];
                var sc = colMap[c];
                if (transpose) {
                    var tmp = sr;
                    sr = sc;
                    sc = tmp;
                }
                var src = sr * 9 + sc;
                p.push(puzzle[src] ? digits[puzzle[src] - 1] : 0);
                s.push(digits[solution[src] - 1]);
            }
        }
        return { puzzle: p, solution: s };
    }

    /** New random game for a level from a bank {easy:[...], medium:[...], hard:[...]} */
    function newGame(bank, level, rnd) {
        rnd = rnd || Math.random;
        var list = bank[level] || bank.easy;
        var src = parse(list[Math.floor(rnd() * list.length)]);
        var sol = solve(src, 1).solution;
        return transform(src, sol, rnd);
    }

    /** Indices of cells whose value duplicates a peer value. */
    function conflicts(values) {
        var out = {};
        for (var i = 0; i < 81; i++) {
            if (!values[i]) continue;
            for (var p = 0; p < PEERS[i].length; p++) {
                if (values[PEERS[i][p]] === values[i]) {
                    out[i] = true;
                    break;
                }
            }
        }
        return out;
    }

    var Sudoku = {
        ROW: ROW,
        COL: COL,
        BOX: BOX,
        PEERS: PEERS,
        parse: parse,
        stringify: stringify,
        solve: solve,
        generateFull: generateFull,
        makePuzzle: makePuzzle,
        gradeSingles: gradeSingles,
        countGivens: countGivens,
        transform: transform,
        newGame: newGame,
        conflicts: conflicts
    };

    root.Sudoku = Sudoku;
    if (typeof module !== 'undefined' && module.exports) module.exports = Sudoku;

})(typeof window !== 'undefined' ? window : this);
