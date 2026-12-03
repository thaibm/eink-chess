/**
 * ====================================================================
 * TIC-TAC-TOE ENGINE (ES5) — rules + minimax bot
 * Board: array of 9 cells: '' | 'X' | 'O'. X always moves first.
 * ====================================================================
 */

(function (root) {
    'use strict';

    var LINES = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8],
        [0, 3, 6], [1, 4, 7], [2, 5, 8],
        [0, 4, 8], [2, 4, 6]
    ];

    function other(p) {
        return p === 'X' ? 'O' : 'X';
    }

    // Returns {winner: 'X'|'O'|'draw'|null, line: [a,b,c]|null}
    function result(b) {
        for (var i = 0; i < LINES.length; i++) {
            var l = LINES[i];
            if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) {
                return { winner: b[l[0]], line: l };
            }
        }
        for (var j = 0; j < 9; j++) {
            if (!b[j]) return { winner: null, line: null };
        }
        return { winner: 'draw', line: null };
    }

    function turnOf(b) {
        var n = 0;
        for (var i = 0; i < 9; i++) if (b[i]) n++;
        return n % 2 === 0 ? 'X' : 'O';
    }

    function empties(b) {
        var out = [];
        for (var i = 0; i < 9; i++) if (!b[i]) out.push(i);
        return out;
    }

    // Negamax with depth preference (win sooner / lose later).
    function minimax(b, player, depth) {
        var r = result(b);
        if (r.winner === 'draw') return 0;
        if (r.winner) return r.winner === player ? 10 - depth : depth - 10;
        var best = -100;
        for (var i = 0; i < 9; i++) {
            if (b[i]) continue;
            b[i] = player;
            var v = -minimax(b, other(player), depth + 1);
            b[i] = '';
            if (v > best) best = v;
        }
        return best;
    }

    function scoredMoves(b, player) {
        var list = [];
        var em = empties(b);
        for (var i = 0; i < em.length; i++) {
            b[em[i]] = player;
            var v = -minimax(b, other(player), 1);
            b[em[i]] = '';
            list.push({ idx: em[i], v: v });
        }
        return list;
    }

    function findWin(b, player) {
        for (var i = 0; i < LINES.length; i++) {
            var l = LINES[i];
            var mine = 0;
            var gap = -1;
            for (var k = 0; k < 3; k++) {
                if (b[l[k]] === player) mine++;
                else if (!b[l[k]]) gap = l[k];
            }
            if (mine === 2 && gap >= 0) return gap;
        }
        return -1;
    }

    /**
     * level 1 (Easy): mostly random, takes an immediate win half the time.
     * level 2 (Medium): wins/blocks, otherwise perfect play 50% of the time.
     * level 3 (Hard): perfect minimax (never loses).
     */
    function bestMove(board, player, level, rnd) {
        rnd = rnd || Math.random;
        var b = board.slice();
        var em = empties(b);
        if (!em.length) return -1;

        function pick(arr) {
            return arr[Math.floor(rnd() * arr.length)];
        }

        if (level <= 1) {
            var w = findWin(b, player);
            if (w >= 0 && rnd() < 0.5) return w;
            return pick(em);
        }
        if (level === 2) {
            var w2 = findWin(b, player);
            if (w2 >= 0) return w2;
            var blk = findWin(b, other(player));
            if (blk >= 0) return blk;
            if (rnd() < 0.5) return pick(em);
        }
        var list = scoredMoves(b, player);
        var bestV = -100;
        for (var i = 0; i < list.length; i++) if (list[i].v > bestV) bestV = list[i].v;
        var top = [];
        for (var j = 0; j < list.length; j++) if (list[j].v === bestV) top.push(list[j].idx);
        return pick(top);
    }

    var TicTacToe = {
        LINES: LINES,
        other: other,
        result: result,
        turnOf: turnOf,
        empties: empties,
        bestMove: bestMove
    };

    root.TicTacToe = TicTacToe;
    if (typeof module !== 'undefined' && module.exports) module.exports = TicTacToe;

})(typeof window !== 'undefined' ? window : this);
