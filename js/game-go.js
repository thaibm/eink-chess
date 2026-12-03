/**
 * ====================================================================
 * GO (CỜ VÂY) ENGINE (ES5) — rules, scoring and Monte-Carlo bot
 *
 * Rules implemented:
 *   - Captures, suicide is illegal, simple ko (single-stone recapture).
 *   - Game ends after two consecutive passes (or resignation).
 *   - Chinese area scoring: stones + surrounded empty points,
 *     komi 7.5 for White. Dead stones are estimated by Monte-Carlo
 *     ownership and can be toggled by the players before confirming.
 *
 * Board layout: padded 1D array of (n+2)^2, values
 *   0 = empty, 1 = black, 2 = white, 3 = border.
 * Public move coordinates are r * n + c (0-based) and PASS = -1.
 *
 * Bot (no Web Workers on Kindle): flat Monte-Carlo with UCB1 over the
 * root moves, heuristic priors, executed in small time slices through
 * setTimeout so the page stays responsive.
 * ====================================================================
 */

(function (root) {
    'use strict';

    var PASS = -1;
    var EMPTY = 0;
    var BORDER = 3;
    var KOMI = 7.5;

    function now() {
        return Date.now ? Date.now() : new Date().getTime();
    }

    // ------------------------------------------------------------------
    // Board
    // ------------------------------------------------------------------
    // Shared scratch marks for flood fills (single-threaded => safe to share
    // between board clones; the global stamp keeps marks from colliding).
    var MARK = [];
    var LIBMARK = [];
    var STAMP = { v: 0 };
    for (var mi = 0; mi < 21 * 21; mi++) {
        MARK.push(0);
        LIBMARK.push(0);
    }

    function Board(n, noInit) {
        this.n = n;
        this.w = n + 2;
        this.nbr = [1, -1, this.w, -this.w];
        this.lastCaptured = [];
        if (noInit) return;
        this.b = [];
        for (var i = 0; i < this.w * this.w; i++) {
            var r = Math.floor(i / this.w);
            var c = i % this.w;
            this.b.push((r === 0 || c === 0 || r === this.w - 1 || c === this.w - 1) ? BORDER : EMPTY);
        }
        this.ko = -1;
        this.toPlay = 1;
        this.passes = 0;
        this.caps = [0, 0, 0]; // stones captured BY color index
    }

    Board.prototype.clone = function () {
        var o = new Board(this.n, true);
        o.b = this.b.slice();
        o.ko = this.ko;
        o.toPlay = this.toPlay;
        o.passes = this.passes;
        o.caps = this.caps.slice();
        return o;
    };

    Board.prototype.pt = function (r, c) {
        return (r + 1) * this.w + (c + 1);
    };

    Board.prototype.rc = function (p) {
        return [Math.floor(p / this.w) - 1, (p % this.w) - 1];
    };

    // Flood fill one group. Returns {stones: [...], libs: n, lib: lastLib}
    Board.prototype.group = function (p) {
        var b = this.b;
        var color = b[p];
        var st = ++STAMP.v;
        var mark = MARK;
        var libMark = LIBMARK;
        var stack = [p];
        var stones = [];
        var libs = 0;
        var lastLib = -1;
        mark[p] = st;
        while (stack.length) {
            var q = stack.pop();
            stones.push(q);
            for (var k = 0; k < 4; k++) {
                var x = q + this.nbr[k];
                var v = b[x];
                if (v === EMPTY) {
                    if (libMark[x] !== st) {
                        libMark[x] = st;
                        libs++;
                        lastLib = x;
                    }
                } else if (v === color && mark[x] !== st) {
                    mark[x] = st;
                    stack.push(x);
                }
            }
        }
        return { stones: stones, libs: libs, lib: lastLib };
    };

    /**
     * Play color at padded point p (or PASS). Returns true if legal.
     * On an illegal move the board is left unchanged.
     */
    Board.prototype.play = function (p, color) {
        color = color || this.toPlay;
        var opp = 3 - color;
        this.lastCaptured = [];
        if (p === PASS) {
            this.passes++;
            this.ko = -1;
            this.toPlay = opp;
            return true;
        }
        var b = this.b;
        if (b[p] !== EMPTY || p === this.ko) return false;
        b[p] = color;
        var captured = this.lastCaptured;
        for (var k = 0; k < 4; k++) {
            var q = p + this.nbr[k];
            if (b[q] === opp) {
                var g = this.group(q);
                if (g.libs === 0) {
                    for (var s = 0; s < g.stones.length; s++) {
                        b[g.stones[s]] = EMPTY;
                        captured.push(g.stones[s]);
                    }
                }
            }
        }
        var own = this.group(p);
        if (own.libs === 0) {
            // suicide (no capture happened, otherwise there would be a liberty)
            b[p] = EMPTY;
            return false;
        }
        if (captured.length === 1 && own.stones.length === 1 && own.libs === 1) {
            this.ko = captured[0];
        } else {
            this.ko = -1;
        }
        this.caps[color] += captured.length;
        this.passes = 0;
        this.toPlay = opp;
        return true;
    };

    Board.prototype.isLegal = function (p, color) {
        if (p === PASS) return true;
        if (this.b[p] !== EMPTY || p === this.ko) return false;
        var c = this.clone();
        return c.play(p, color);
    };

    // Point that a player should not fill: surrounded by own stones/border
    // with at most one (zero on the edge) diagonal held by the opponent.
    Board.prototype.isEye = function (p, color) {
        var b = this.b;
        var w = this.w;
        var edge = false;
        for (var k = 0; k < 4; k++) {
            var v = b[p + this.nbr[k]];
            if (v === BORDER) edge = true;
            else if (v !== color) return false;
        }
        var bad = 0;
        var diag = [w + 1, w - 1, -w + 1, -w - 1];
        for (var d = 0; d < 4; d++) {
            if (b[p + diag[d]] === 3 - color) bad++;
        }
        return edge ? bad === 0 : bad <= 1;
    };

    /**
     * Area score. dead: optional map {paddedPoint: true} of dead stones.
     * Returns {black, white, owner: array (padded index -> 0/1/2), diff}
     * diff = black - (white + komi).
     */
    Board.prototype.score = function (dead, komi) {
        dead = dead || {};
        komi = typeof komi === 'number' ? komi : KOMI;
        var b = this.b.slice();
        for (var key in dead) {
            if (dead.hasOwnProperty(key) && dead[key]) b[parseInt(key, 10)] = EMPTY;
        }
        var owner = [];
        var seen = [];
        for (var i = 0; i < b.length; i++) {
            owner.push(0);
            seen.push(false);
        }
        var black = 0;
        var white = 0;
        for (var p = 0; p < b.length; p++) {
            var v = b[p];
            if (v === 1 || v === 2) {
                owner[p] = v;
                if (v === 1) black++;
                else white++;
            } else if (v === EMPTY && !seen[p]) {
                // flood empty region
                var region = [];
                var stack = [p];
                var touch = 0; // bit 1 = black, bit 2 = white
                seen[p] = true;
                while (stack.length) {
                    var q = stack.pop();
                    region.push(q);
                    for (var k = 0; k < 4; k++) {
                        var x = q + this.nbr[k];
                        var vx = b[x];
                        if (vx === EMPTY && !seen[x]) {
                            seen[x] = true;
                            stack.push(x);
                        } else if (vx === 1) {
                            touch |= 1;
                        } else if (vx === 2) {
                            touch |= 2;
                        }
                    }
                }
                if (touch === 1 || touch === 2) {
                    for (var rr = 0; rr < region.length; rr++) owner[region[rr]] = touch;
                    if (touch === 1) black += region.length;
                    else white += region.length;
                }
            }
        }
        return { black: black, white: white + komi, owner: owner, diff: black - white - komi };
    };

    // Fast playout scoring: stone or single-colour-neighbour empty point.
    Board.prototype.quickOwner = function (p) {
        var v = this.b[p];
        if (v === 1 || v === 2) return v;
        if (v !== EMPTY) return 0;
        var seenB = false;
        var seenW = false;
        for (var k = 0; k < 4; k++) {
            var x = this.b[p + this.nbr[k]];
            if (x === 1) seenB = true;
            else if (x === 2) seenW = true;
        }
        if (seenB && !seenW) return 1;
        if (seenW && !seenB) return 2;
        return 0;
    };

    Board.prototype.points = function () {
        var out = [];
        for (var r = 0; r < this.n; r++) {
            for (var c = 0; c < this.n; c++) out.push(this.pt(r, c));
        }
        return out;
    };

    // ------------------------------------------------------------------
    // Random playout to the end; returns black-minus-white area diff
    // (komi included) and fills ownership counters when given.
    // ------------------------------------------------------------------
    function playout(board, rnd, own, komi) {
        var bd = board;
        var empties = [];
        var all = bd.points();
        var i;
        for (i = 0; i < all.length; i++) if (bd.b[all[i]] === EMPTY) empties.push(all[i]);
        var maxMoves = bd.n * bd.n * 3;
        var moves = 0;
        var passes = bd.passes;
        while (moves < maxMoves && passes < 2) {
            var color = bd.toPlay;
            var n = empties.length;
            var moved = false;
            while (n > 0) {
                var j = Math.floor(rnd() * n);
                var p = empties[j];
                if (!bd.isEye(p, color) && bd.play(p, color)) {
                    empties[j] = empties[empties.length - 1];
                    empties.pop();
                    for (var c = 0; c < bd.lastCaptured.length; c++) empties.push(bd.lastCaptured[c]);
                    moved = true;
                    break;
                }
                // move candidate to the tail so it is skipped this turn
                n--;
                var tmp = empties[j];
                empties[j] = empties[n];
                empties[n] = tmp;
            }
            if (!moved) {
                bd.play(PASS, color);
                passes++;
            } else {
                passes = 0;
            }
            moves++;
        }
        var black = 0;
        var white = 0;
        for (i = 0; i < all.length; i++) {
            var o = bd.quickOwner(all[i]);
            if (o === 1) black++;
            else if (o === 2) white++;
            if (own) own[i] += (o === 1 ? 1 : (o === 2 ? -1 : 0));
        }
        return black - white - (typeof komi === 'number' ? komi : KOMI);
    }

    // ------------------------------------------------------------------
    // Heuristic move value (used as MC prior and by the Easy bot)
    // ------------------------------------------------------------------
    function heuristic(board, p, color, moveNo) {
        var b = board.b;
        var opp = 3 - color;
        var score = 0;
        var k;
        for (k = 0; k < 4; k++) {
            var q = p + board.nbr[k];
            if (b[q] === opp) {
                var g = board.group(q);
                if (g.libs === 1) score += 60 + 12 * g.stones.length;
                else if (g.libs === 2) score += 6;
            } else if (b[q] === color) {
                var g2 = board.group(q);
                if (g2.libs === 1) score += 45 + 10 * g2.stones.length;
            }
        }
        var c = board.clone();
        if (!c.play(p, color)) return null; // illegal
        var mine = c.group(p);
        if (mine.libs === 1 && c.lastCaptured.length === 0) score -= 50 + 12 * mine.stones.length;
        else if (mine.libs >= 3) score += 3;

        var rc = board.rc(p);
        var n = board.n;
        var line = Math.min(rc[0], rc[1], n - 1 - rc[0], n - 1 - rc[1]);
        if (moveNo < n * 2) {
            if (line === 0) score -= 14;
            else if (line === 1) score -= 4;
            else if (line === 2) score += 4;
        } else if (line === 0) {
            score -= 3;
        }
        var near = false;
        for (var dr = -2; dr <= 2 && !near; dr++) {
            for (var dc = -2; dc <= 2; dc++) {
                var rr = rc[0] + dr;
                var cc = rc[1] + dc;
                if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
                var v = b[board.pt(rr, cc)];
                if (v === 1 || v === 2) {
                    near = true;
                    break;
                }
            }
        }
        if (near) score += 4;
        return score;
    }

    function rootCandidates(board, color, moveNo) {
        var out = [];
        var all = board.points();
        for (var i = 0; i < all.length; i++) {
            var p = all[i];
            if (board.b[p] !== EMPTY || p === board.ko) continue;
            if (board.isEye(p, color)) continue;
            var h = heuristic(board, p, color, moveNo);
            if (h === null) continue;
            // Before the endgame, first-line moves without tactical value
            // (capture / saving a group) are almost always bad: skip them so
            // the few playouts a Kindle can afford go to sensible moves.
            if (moveNo < board.n * board.n / 3 && h < 20) {
                var rc = board.rc(p);
                var n = board.n;
                if (rc[0] === 0 || rc[1] === 0 || rc[0] === n - 1 || rc[1] === n - 1) continue;
            }
            out.push({ p: p, h: h });
        }
        return out;
    }

    /**
     * Bot move (asynchronous, time sliced).
     * opts: { level: 1..3, moveNo, oppPassed, rnd, sliceMs }
     * cb({ move: paddedPoint | PASS | 'resign', winrate })
     */
    var LEVEL_CFG = {
        1: { playouts: 0, timeMs: 0 },
        2: { playouts: 700, timeMs: 4000 },
        3: { playouts: 2500, timeMs: 9000 }
    };

    function think(board, opts, cb) {
        var rnd = opts.rnd || Math.random;
        var color = board.toPlay;
        var level = opts.level || 2;
        var moveNo = opts.moveNo || 0;
        var cands = rootCandidates(board, color, moveNo);
        var cfg = LEVEL_CFG[level] || LEVEL_CFG[2];
        var sync = !!opts.sync;

        function done(res) {
            if (sync) cb(res);
            else setTimeout(function () { cb(res); }, 0);
        }

        if (!cands.length) {
            done({ move: PASS, winrate: 0.5 });
            return;
        }

        if (level <= 1) {
            // Easy: heuristic with noise, passes when the opponent passes late
            if (opts.oppPassed && moveNo > board.n * board.n / 3) {
                done({ move: PASS, winrate: 0.5 });
                return;
            }
            for (var i = 0; i < cands.length; i++) cands[i].v = cands[i].h + rnd() * 30;
            cands.sort(function (a, z) { return z.v - a.v; });
            if (moveNo > board.n * board.n && cands[0].h < -10) {
                done({ move: PASS, winrate: 0.5 });
                return;
            }
            done({ move: cands[0].p, winrate: 0.5 });
            return;
        }

        // Flat MC with UCB1 and heuristic priors.
        var all = board.points();
        var own = [];
        for (var o = 0; o < all.length; o++) own.push(0);
        for (var c = 0; c < cands.length; c++) {
            var prior = Math.max(-0.35, Math.min(0.35, cands[c].h / 150));
            cands[c].visits = 8;
            cands[c].wins = 8 * (0.5 + prior);
        }
        var total = 0;
        var passRuns = 0;
        var passWins = 0;
        var started = now();
        var sliceMs = opts.sliceMs || 120;

        function iterate() {
            var logT = Math.log(total + cands.length * 8 + 1);
            var best = null;
            var bestU = -1;
            for (var i2 = 0; i2 < cands.length; i2++) {
                var cd = cands[i2];
                var u = cd.wins / cd.visits + 0.9 * Math.sqrt(logT / cd.visits);
                if (u > bestU) {
                    bestU = u;
                    best = cd;
                }
            }
            var bd = board.clone();
            bd.play(best.p, color);
            var diff = playout(bd, rnd, own);
            var win = (color === 1) ? (diff > 0) : (diff < 0);
            best.visits++;
            if (win) best.wins++;
            total++;
            // occasionally evaluate passing (only meaningful late or after opp pass)
            if (opts.oppPassed && total % 4 === 0) {
                var pb = board.clone();
                pb.play(PASS, color);
                var d2 = playout(pb, rnd, null);
                passRuns++;
                if ((color === 1) ? (d2 > 0) : (d2 < 0)) passWins++;
            }
        }

        function finish() {
            var best = cands[0];
            for (var i3 = 1; i3 < cands.length; i3++) {
                if (cands[i3].visits > best.visits) best = cands[i3];
            }
            var wr = best.wins / best.visits;
            if (opts.oppPassed && passRuns > 5 && passWins / passRuns >= wr - 0.02) {
                done({ move: PASS, winrate: passWins / passRuns, ownership: own, playouts: total });
                return;
            }
            if (wr < 0.06 && total > 200 && moveNo > board.n * board.n / 2) {
                done({ move: 'resign', winrate: wr, playouts: total });
                return;
            }
            done({ move: best.p, winrate: wr, ownership: own, playouts: total });
        }

        if (sync) {
            while (total < cfg.playouts) iterate();
            finish();
            return;
        }

        function step() {
            var sliceEnd = now() + sliceMs;
            while (now() < sliceEnd && total < cfg.playouts) iterate();
            if (total >= cfg.playouts || now() - started >= cfg.timeMs) finish();
            else setTimeout(step, 0);
        }
        step();
    }

    /**
     * Estimate dead stones after the game ends.
     * cb(deadMap) where deadMap = {paddedPoint: true}
     */
    function estimateDead(board, opts, cb) {
        var rnd = (opts && opts.rnd) || Math.random;
        var runs = (opts && opts.runs) || 120;
        var all = board.points();
        var own = [];
        for (var i = 0; i < all.length; i++) own.push(0);
        var done = 0;
        var sync = opts && opts.sync;

        function finish() {
            var dead = {};
            var seen = {};
            var idxOf = {};
            for (var a = 0; a < all.length; a++) idxOf[all[a]] = a;
            for (var j = 0; j < all.length; j++) {
                var p = all[j];
                var v = board.b[p];
                if ((v !== 1 && v !== 2) || seen[p]) continue;
                var g = board.group(p);
                var sum = 0;
                for (var s = 0; s < g.stones.length; s++) {
                    seen[g.stones[s]] = true;
                    sum += own[idxOf[g.stones[s]]];
                }
                var avg = sum / (g.stones.length * runs); // +1 black ... -1 white
                var isDead = (v === 1 && avg < -0.3) || (v === 2 && avg > 0.3);
                if (isDead) {
                    for (var s2 = 0; s2 < g.stones.length; s2++) dead[g.stones[s2]] = true;
                }
            }
            cb(dead);
        }

        function step() {
            var end = now() + 120;
            while (done < runs && (sync || now() < end)) {
                var bd = board.clone();
                bd.passes = 0;
                playout(bd, rnd, own);
                done++;
            }
            if (done >= runs) finish();
            else setTimeout(step, 0);
        }
        step();
    }

    // Replay a list of public moves (r*n+c or PASS) onto a new board.
    function replay(n, moves) {
        var bd = new Board(n);
        for (var i = 0; i < moves.length; i++) {
            var m = moves[i];
            if (m === PASS) bd.play(PASS);
            else bd.play(bd.pt(Math.floor(m / n), m % n));
        }
        return bd;
    }

    function starPoints(n) {
        if (n === 9) return [[2, 2], [2, 6], [6, 2], [6, 6], [4, 4]];
        if (n === 13) return [[3, 3], [3, 9], [9, 3], [9, 9], [6, 6]];
        if (n === 19) return [[3, 3], [3, 9], [3, 15], [9, 3], [9, 9], [9, 15], [15, 3], [15, 9], [15, 15]];
        return [];
    }

    var Go = {
        PASS: PASS,
        KOMI: KOMI,
        Board: Board,
        playout: playout,
        heuristic: heuristic,
        think: think,
        estimateDead: estimateDead,
        replay: replay,
        starPoints: starPoints
    };

    root.GoGame = Go;
    if (typeof module !== 'undefined' && module.exports) module.exports = Go;

})(typeof window !== 'undefined' ? window : this);
