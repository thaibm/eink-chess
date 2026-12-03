/**
 * ====================================================================
 * CARO / GOMOKU ENGINE (ES5) — rules + heuristic bot
 * Board: flat array size*size, 0 = empty, 1 = X (moves first), 2 = O.
 * Rules:
 *   - 'free'    : 5 or more in a row wins.
 *   - 'blocked' : Vietnamese rule "chặn 2 đầu" — a line of 5+ does NOT
 *                 win if BOTH ends are blocked by opponent stones.
 *                 (The board edge does not count as a block.)
 * ====================================================================
 */

(function (root) {
    'use strict';

    var DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

    function createBoard(size) {
        var b = [];
        for (var i = 0; i < size * size; i++) b.push(0);
        return b;
    }

    function at(b, size, r, c) {
        if (r < 0 || c < 0 || r >= size || c >= size) return -1; // edge
        return b[r * size + c];
    }

    /**
     * Check whether the stone just placed at (r,c) wins.
     * Returns the winning cells [[r,c],...] or null.
     */
    function checkWin(b, size, r, c, rule) {
        var p = b[r * size + c];
        if (!p) return null;
        var opp = p === 1 ? 2 : 1;
        for (var d = 0; d < 4; d++) {
            var dr = DIRS[d][0];
            var dc = DIRS[d][1];
            var cells = [[r, c]];
            var rr = r + dr;
            var cc = c + dc;
            while (at(b, size, rr, cc) === p) {
                cells.push([rr, cc]);
                rr += dr;
                cc += dc;
            }
            var endA = at(b, size, rr, cc);
            rr = r - dr;
            cc = c - dc;
            while (at(b, size, rr, cc) === p) {
                cells.push([rr, cc]);
                rr -= dr;
                cc -= dc;
            }
            var endB = at(b, size, rr, cc);
            if (cells.length >= 5) {
                if (rule === 'blocked' && endA === opp && endB === opp) continue;
                return cells;
            }
        }
        return null;
    }

    // ------------------------------------------------------------------
    // Pattern evaluation. For a candidate cell we read the 9-cell line
    // (4 each side) in every direction as a string:
    //   '1' = own stone (the candidate is placed at index 4),
    //   '0' = empty, '2' = opponent or board edge.
    // Only pattern matches that include the candidate (index 4) count.
    // ------------------------------------------------------------------
    var PATTERNS = [
        ['11111', 1000000],
        ['011110', 120000],
        ['011112', 12000], ['211110', 12000],
        ['10111', 11000], ['11101', 11000], ['11011', 11000],
        ['01111', 10000], ['11110', 10000],
        ['011100', 9000], ['001110', 9000], ['011010', 8000], ['010110', 8000],
        ['211100', 900], ['001112', 900], ['211010', 800], ['010112', 800],
        ['210110', 800], ['011012', 800], ['10011', 700], ['11001', 700], ['10101', 700],
        ['001100', 600], ['011000', 500], ['000110', 500], ['010100', 400], ['001010', 400],
        ['010010', 300],
        ['211000', 80], ['000112', 80], ['210100', 70], ['001012', 70],
        ['010000', 20], ['000010', 20], ['001000', 25], ['000100', 25]
    ];

    function lineString(b, size, r, c, dr, dc, p) {
        var s = '';
        for (var k = -4; k <= 4; k++) {
            if (k === 0) {
                s += '1';
                continue;
            }
            var v = at(b, size, r + dr * k, c + dc * k);
            if (v === p) s += '1';
            else if (v === 0) s += '0';
            else s += '2';
        }
        return s;
    }

    function patternScore(s) {
        var total = 0;
        for (var i = 0; i < PATTERNS.length; i++) {
            var pat = PATTERNS[i][0];
            var from = 0;
            var idx = s.indexOf(pat, from);
            var best = 0;
            while (idx >= 0) {
                if (idx <= 4 && idx + pat.length > 4) {
                    best = PATTERNS[i][1];
                    break;
                }
                from = idx + 1;
                idx = s.indexOf(pat, from);
            }
            if (best) {
                total = best;
                break; // patterns are sorted strongest first
            }
        }
        return total;
    }

    // Value of placing player p at empty (r,c). Combines the 4 lines and
    // rewards double threats (e.g. four + open three, double open three).
    function cellValue(b, size, r, c, p) {
        var sum = 0;
        var strong = 0;
        for (var d = 0; d < 4; d++) {
            var v = patternScore(lineString(b, size, r, c, DIRS[d][0], DIRS[d][1], p));
            if (v >= 8000) strong++;
            sum += v;
        }
        if (strong >= 2 && sum < 1000000) sum += 100000; // double threat ~ winning
        return sum;
    }

    function candidates(b, size, dist) {
        var out = [];
        var any = false;
        for (var i = 0; i < b.length; i++) {
            if (b[i]) {
                any = true;
                break;
            }
        }
        if (!any) {
            var m = Math.floor(size / 2);
            return [m * size + m];
        }
        for (var r = 0; r < size; r++) {
            for (var c = 0; c < size; c++) {
                if (b[r * size + c]) continue;
                var near = false;
                for (var dr = -dist; dr <= dist && !near; dr++) {
                    for (var dc = -dist; dc <= dist; dc++) {
                        if (at(b, size, r + dr, c + dc) > 0) {
                            near = true;
                            break;
                        }
                    }
                }
                if (near) out.push(r * size + c);
            }
        }
        return out;
    }

    function rankMoves(b, size, p, defWeight) {
        var opp = p === 1 ? 2 : 1;
        var cands = candidates(b, size, 2);
        var list = [];
        for (var i = 0; i < cands.length; i++) {
            var r = Math.floor(cands[i] / size);
            var c = cands[i] % size;
            var att = cellValue(b, size, r, c, p);
            var def = cellValue(b, size, r, c, opp);
            list.push({ idx: cands[i], att: att, def: def, v: att + def * defWeight });
        }
        list.sort(function (a, z) { return z.v - a.v; });
        return list;
    }

    /**
     * Levels:
     *  1 Easy   — weak defence, picks randomly among the top 6.
     *  2 Medium — full heuristic, slight randomness among near-equal moves.
     *  3 Hard   — heuristic + 2-ply look-ahead on the best 8 candidates.
     *  4 Expert — heuristic + 2-ply look-ahead on the best 12 candidates.
     */
    function bestMove(board, size, p, level, rule, rnd) {
        rnd = rnd || Math.random;
        var b = board.slice();
        var opp = p === 1 ? 2 : 1;
        var list = rankMoves(b, size, p, level <= 1 ? 0.55 : 0.92);
        if (!list.length) return -1;

        // Always take a real win; always stop the opponent's real win (lvl>=2).
        for (var i = 0; i < list.length; i++) {
            if (list[i].att >= 1000000) {
                b[list[i].idx] = p;
                var w = checkWin(b, size, Math.floor(list[i].idx / size), list[i].idx % size, rule);
                b[list[i].idx] = 0;
                if (w) return list[i].idx;
            }
        }
        if (level >= 2) {
            for (var j = 0; j < list.length; j++) {
                if (list[j].def >= 1000000) {
                    b[list[j].idx] = opp;
                    var w2 = checkWin(b, size, Math.floor(list[j].idx / size), list[j].idx % size, rule);
                    b[list[j].idx] = 0;
                    if (w2) return list[j].idx;
                }
            }
        }

        if (level <= 1) {
            var n = Math.min(6, list.length);
            return list[Math.floor(rnd() * n)].idx;
        }
        if (level === 2) {
            var top = [list[0]];
            for (var k = 1; k < list.length && k < 4; k++) {
                if (list[k].v >= list[0].v * 0.9) top.push(list[k]);
            }
            return top[Math.floor(rnd() * top.length)].idx;
        }

        // Look-ahead: my move, then the opponent's strongest reply.
        // Kept narrow: Kindle's JIT-less WebKit is ~100x slower than V8.
        var width = level >= 4 ? 12 : 8;
        var bestIdx = list[0].idx;
        var bestScore = -Infinity;
        for (var m = 0; m < list.length && m < width; m++) {
            var mv = list[m];
            b[mv.idx] = p;
            var replies = rankMoves(b, size, opp, 0.9);
            var oppBest = replies.length ? replies[0] : null;
            var score = mv.att * 1.0 + mv.def * 0.9;
            if (oppBest) {
                // opponent attack after my move; if it is a forced win for them, avoid
                score -= oppBest.att * 0.85;
                // keep my follow-up potential (Expert only — costs a full scan)
                if (level >= 4) {
                    var mine = rankMoves(b, size, p, 0.0);
                    if (mine.length) score += mine[0].att * 0.25;
                }
            }
            b[mv.idx] = 0;
            if (score > bestScore) {
                bestScore = score;
                bestIdx = mv.idx;
            }
        }
        return bestIdx;
    }

    var Caro = {
        createBoard: createBoard,
        checkWin: checkWin,
        cellValue: cellValue,
        candidates: candidates,
        bestMove: bestMove
    };

    root.Caro = Caro;
    if (typeof module !== 'undefined' && module.exports) module.exports = Caro;

})(typeof window !== 'undefined' ? window : this);
