/**
 * ====================================================================
 * XIANGQI (CỜ TƯỚNG) ENGINE (ES5) — rules + alpha-beta bot
 *
 * Board: 10 rows x 9 columns, index = r * 9 + c.
 *   Row 0 is Black's back rank (top), row 9 is Red's back rank (bottom).
 *   Red moves first.
 * Piece codes: type | (side ? 8 : 0)
 *   K=1 General (Tướng), A=2 Advisor (Sĩ), B=3 Elephant (Tượng),
 *   N=4 Horse (Mã), R=5 Chariot (Xe), C=6 Cannon (Pháo), P=7 Soldier (Tốt)
 * Move encoding: from | (to << 7)
 *
 * Rules: full movement rules incl. palace, river, horse leg, elephant eye,
 * cannon screen and "flying general" (kings may not face each other).
 * A side with no legal move loses (checkmate or stalemate).
 * Simplified draw rules: threefold repetition, 120 plies without capture,
 * or no attacking pieces left on both sides.
 * ====================================================================
 */

(function (root) {
    'use strict';

    var RED = 0;
    var BLACK = 1;
    var K = 1, A = 2, B = 3, N = 4, R = 5, C = 6, P = 7;
    var MATE = 100000;

    function sideOf(p) {
        return (p & 8) ? BLACK : RED;
    }

    function typeOf(p) {
        return p & 7;
    }

    function initialBoard() {
        var b = [];
        var i;
        for (i = 0; i < 90; i++) b.push(0);
        var back = [R, N, B, A, K, A, B, N, R];
        for (i = 0; i < 9; i++) {
            b[i] = back[i] | 8;
            b[81 + i] = back[i];
        }
        b[2 * 9 + 1] = C | 8;
        b[2 * 9 + 7] = C | 8;
        b[7 * 9 + 1] = C;
        b[7 * 9 + 7] = C;
        for (i = 0; i < 9; i += 2) {
            b[3 * 9 + i] = P | 8;
            b[6 * 9 + i] = P;
        }
        return b;
    }

    // --- Zobrist keys (31-bit, deterministic PRNG so hashes are stable) ---
    var ZOB = [];
    var ZOB_SIDE;
    (function () {
        var seed = 0x2545F491;
        function rnd() {
            seed ^= seed << 13;
            seed ^= seed >>> 17;
            seed ^= seed << 5;
            return (seed >>> 1);
        }
        for (var p = 0; p < 16; p++) {
            var row = [];
            for (var s = 0; s < 90; s++) row.push(rnd());
            ZOB.push(row);
        }
        ZOB_SIDE = rnd();
    })();

    function Position(board, turn) {
        this.b = board ? board.slice() : initialBoard();
        this.turn = typeof turn === 'number' ? turn : RED;
        this.kings = [-1, -1];
        this.hash = 0;
        for (var i = 0; i < 90; i++) {
            var p = this.b[i];
            if (!p) continue;
            if (typeOf(p) === K) this.kings[sideOf(p)] = i;
            this.hash ^= ZOB[p][i];
        }
        if (this.turn === BLACK) this.hash ^= ZOB_SIDE;
        this.hist = [];     // stack of {m, cap, hash, quiet}
        this.quiet = 0;     // plies since last capture
    }

    Position.prototype.make = function (m) {
        var from = m & 127;
        var to = m >> 7;
        var b = this.b;
        var mv = b[from];
        var cap = b[to];
        this.hist.push({ m: m, cap: cap, hash: this.hash, quiet: this.quiet });
        this.hash ^= ZOB[mv][from] ^ ZOB[mv][to] ^ ZOB_SIDE;
        if (cap) this.hash ^= ZOB[cap][to];
        b[to] = mv;
        b[from] = 0;
        if (typeOf(mv) === K) this.kings[sideOf(mv)] = to;
        this.quiet = cap ? 0 : this.quiet + 1;
        this.turn ^= 1;
    };

    Position.prototype.unmake = function () {
        var h = this.hist.pop();
        var from = h.m & 127;
        var to = h.m >> 7;
        var b = this.b;
        var mv = b[to];
        b[from] = mv;
        b[to] = h.cap;
        if (typeOf(mv) === K) this.kings[sideOf(mv)] = from;
        this.hash = h.hash;
        this.quiet = h.quiet;
        this.turn ^= 1;
    };

    function inPalace(r, c, s) {
        if (c < 3 || c > 5) return false;
        return s === RED ? (r >= 7 && r <= 9) : (r >= 0 && r <= 2);
    }

    var ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    var DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    // horse: dr, dc, leg dr, leg dc
    var HORSE = [[-2, -1, -1, 0], [-2, 1, -1, 0], [2, -1, 1, 0], [2, 1, 1, 0],
        [-1, -2, 0, -1], [1, -2, 0, -1], [-1, 2, 0, 1], [1, 2, 0, 1]];

    /** Pseudo-legal moves for the side to move. capturesOnly for quiescence. */
    Position.prototype.gen = function (capturesOnly) {
        var b = this.b;
        var s = this.turn;
        var out = [];
        var i, d, rr, cc, to, q;

        function add(from, t) {
            var tq = b[t];
            if (tq && sideOf(tq) === s) return;
            if (capturesOnly && !tq) return;
            out.push(from | (t << 7));
        }

        for (var from = 0; from < 90; from++) {
            var p = b[from];
            if (!p || sideOf(p) !== s) continue;
            var r = (from / 9) | 0;
            var c = from % 9;
            var tp = typeOf(p);
            if (tp === R) {
                for (d = 0; d < 4; d++) {
                    rr = r + ORTHO[d][0];
                    cc = c + ORTHO[d][1];
                    while (rr >= 0 && rr < 10 && cc >= 0 && cc < 9) {
                        to = rr * 9 + cc;
                        q = b[to];
                        if (!q) {
                            if (!capturesOnly) out.push(from | (to << 7));
                        } else {
                            if (sideOf(q) !== s) out.push(from | (to << 7));
                            break;
                        }
                        rr += ORTHO[d][0];
                        cc += ORTHO[d][1];
                    }
                }
            } else if (tp === C) {
                for (d = 0; d < 4; d++) {
                    rr = r + ORTHO[d][0];
                    cc = c + ORTHO[d][1];
                    var screen = false;
                    while (rr >= 0 && rr < 10 && cc >= 0 && cc < 9) {
                        to = rr * 9 + cc;
                        q = b[to];
                        if (!screen) {
                            if (!q) {
                                if (!capturesOnly) out.push(from | (to << 7));
                            } else {
                                screen = true;
                            }
                        } else if (q) {
                            if (sideOf(q) !== s) out.push(from | (to << 7));
                            break;
                        }
                        rr += ORTHO[d][0];
                        cc += ORTHO[d][1];
                    }
                }
            } else if (tp === N) {
                for (d = 0; d < 8; d++) {
                    rr = r + HORSE[d][0];
                    cc = c + HORSE[d][1];
                    if (rr < 0 || rr > 9 || cc < 0 || cc > 8) continue;
                    if (b[(r + HORSE[d][2]) * 9 + c + HORSE[d][3]]) continue; // leg blocked
                    add(from, rr * 9 + cc);
                }
            } else if (tp === P) {
                var fwd = s === RED ? -1 : 1;
                rr = r + fwd;
                if (rr >= 0 && rr <= 9) add(from, rr * 9 + c);
                var crossed = s === RED ? r <= 4 : r >= 5;
                if (crossed) {
                    if (c > 0) add(from, r * 9 + c - 1);
                    if (c < 8) add(from, r * 9 + c + 1);
                }
            } else if (tp === B) {
                for (d = 0; d < 4; d++) {
                    rr = r + DIAG[d][0] * 2;
                    cc = c + DIAG[d][1] * 2;
                    if (rr < 0 || rr > 9 || cc < 0 || cc > 8) continue;
                    if (s === RED ? rr < 5 : rr > 4) continue; // cannot cross river
                    if (b[(r + DIAG[d][0]) * 9 + c + DIAG[d][1]]) continue; // eye blocked
                    add(from, rr * 9 + cc);
                }
            } else if (tp === A) {
                for (d = 0; d < 4; d++) {
                    rr = r + DIAG[d][0];
                    cc = c + DIAG[d][1];
                    if (inPalace(rr, cc, s)) add(from, rr * 9 + cc);
                }
            } else if (tp === K) {
                for (d = 0; d < 4; d++) {
                    rr = r + ORTHO[d][0];
                    cc = c + ORTHO[d][1];
                    if (inPalace(rr, cc, s)) add(from, rr * 9 + cc);
                }
            }
        }
        return out;
    };

    /** Is square sq attacked by side `by`? (includes flying-general rule) */
    Position.prototype.attacked = function (sq, by) {
        var b = this.b;
        var r = (sq / 9) | 0;
        var c = sq % 9;
        var d, rr, cc, q;
        for (d = 0; d < 4; d++) {
            var dr = ORTHO[d][0];
            var dc = ORTHO[d][1];
            rr = r + dr;
            cc = c + dc;
            var found = 0;
            while (rr >= 0 && rr < 10 && cc >= 0 && cc < 9) {
                q = b[rr * 9 + cc];
                if (q) {
                    if (found === 0) {
                        if (sideOf(q) === by && (typeOf(q) === R || (typeOf(q) === K && dc === 0))) return true;
                        found = 1;
                    } else {
                        if (sideOf(q) === by && typeOf(q) === C) return true;
                        break;
                    }
                }
                rr += dr;
                cc += dc;
            }
        }
        for (d = 0; d < 8; d++) {
            var hr = r + HORSE[d][0];
            var hc = c + HORSE[d][1];
            if (hr < 0 || hr > 9 || hc < 0 || hc > 8) continue;
            q = b[hr * 9 + hc];
            if (!q || sideOf(q) !== by || typeOf(q) !== N) continue;
            var lr, lc;
            if (HORSE[d][0] === 2 || HORSE[d][0] === -2) {
                lr = r + HORSE[d][0] / 2;
                lc = c + HORSE[d][1];
            } else {
                lr = r + HORSE[d][0];
                lc = c + HORSE[d][1] / 2;
            }
            if (!b[lr * 9 + lc]) return true;
        }
        var pawn = P | (by === BLACK ? 8 : 0);
        var behind = by === RED ? r + 1 : r - 1;
        if (behind >= 0 && behind <= 9 && b[behind * 9 + c] === pawn) return true;
        var sideCrossed = by === RED ? r <= 4 : r >= 5;
        if (sideCrossed) {
            if (c > 0 && b[r * 9 + c - 1] === pawn) return true;
            if (c < 8 && b[r * 9 + c + 1] === pawn) return true;
        }
        return false;
    };

    Position.prototype.inCheck = function (s) {
        if (typeof s !== 'number') s = this.turn;
        return this.attacked(this.kings[s], s ^ 1);
    };

    Position.prototype.legalMoves = function () {
        var ps = this.gen(false);
        var out = [];
        var me = this.turn;
        for (var i = 0; i < ps.length; i++) {
            this.make(ps[i]);
            if (!this.attacked(this.kings[me], me ^ 1)) out.push(ps[i]);
            this.unmake();
        }
        return out;
    };

    Position.prototype.isLegal = function (m) {
        var lm = this.legalMoves();
        for (var i = 0; i < lm.length; i++) if (lm[i] === m) return true;
        return false;
    };

    Position.prototype.repetitions = function () {
        var n = 1;
        for (var i = this.hist.length - 2; i >= 0; i -= 2) {
            if (this.hist[i].hash === this.hash) n++;
        }
        return n;
    };

    function hasAttackers(b, s) {
        for (var i = 0; i < 90; i++) {
            var p = b[i];
            if (p && sideOf(p) === s) {
                var tp = typeOf(p);
                if (tp === R || tp === N || tp === C || tp === P) return true;
            }
        }
        return false;
    }

    /**
     * Game status for the side to move.
     * {over, winner (RED|BLACK|-1 draw), reason: 'checkmate'|'stalemate'|'repetition'|'moves'|'material'}
     */
    Position.prototype.status = function () {
        var legal = this.legalMoves();
        if (!legal.length) {
            return { over: true, winner: this.turn ^ 1, reason: this.inCheck() ? 'checkmate' : 'stalemate' };
        }
        if (this.repetitions() >= 3) return { over: true, winner: -1, reason: 'repetition' };
        if (this.quiet >= 120) return { over: true, winner: -1, reason: 'moves' };
        if (!hasAttackers(this.b, RED) && !hasAttackers(this.b, BLACK)) return { over: true, winner: -1, reason: 'material' };
        return { over: false, winner: null, reason: null, check: this.inCheck() };
    };

    // ------------------------------------------------------------------
    // Evaluation (from Red's point of view, returned for side to move)
    // ------------------------------------------------------------------
    var VALUE = [0, 6000, 120, 120, 270, 600, 285, 30];

    // Bonus by (row from own side 0..9, col) for some pieces. Row index here
    // is "advancement": 0 = own back rank, 9 = enemy back rank.
    function pawnBonus(adv, c) {
        if (adv < 5) return adv === 4 && (c === 2 || c === 4 || c === 6) ? 5 : 0; // not crossed
        var center = (c >= 3 && c <= 5) ? 20 : 8;
        if (adv === 9) return 20; // bottom-line soldier is weaker
        return 40 + center + (adv >= 7 ? 15 : 0);
    }

    function horseBonus(adv, c) {
        var v = (4 - Math.abs(c - 4)) * 4 + (adv >= 3 && adv <= 7 ? adv * 3 : 0);
        if (c === 0 || c === 8) v -= 10;
        return v;
    }

    function cannonBonus(adv, c) {
        var v = (c === 4 ? 12 : 0);
        if (adv === 2) v += 4;
        if (adv >= 7) v -= 6;
        return v;
    }

    function rookBonus(adv, c) {
        var v = (c === 0 || c === 8) ? -6 : 0;
        if (adv >= 5) v += 14;
        if (adv === 8) v += 10;
        return v;
    }

    Position.prototype.evaluate = function () {
        var b = this.b;
        var score = 0;
        for (var i = 0; i < 90; i++) {
            var p = b[i];
            if (!p) continue;
            var s = sideOf(p);
            var tp = typeOf(p);
            var r = (i / 9) | 0;
            var c = i % 9;
            var adv = s === RED ? 9 - r : r;
            var v = VALUE[tp];
            if (tp === P) v += pawnBonus(adv, c);
            else if (tp === N) v += horseBonus(adv, c);
            else if (tp === C) v += cannonBonus(adv, c);
            else if (tp === R) v += rookBonus(adv, c);
            score += s === RED ? v : -v;
        }
        return this.turn === RED ? score : -score;
    };

    // ------------------------------------------------------------------
    // Search
    // ------------------------------------------------------------------
    function now() {
        return Date.now ? Date.now() : new Date().getTime();
    }

    var TT_SIZE = 1 << 16;

    function Searcher(pos, deadline) {
        this.pos = pos;
        this.deadline = deadline;
        this.nodes = 0;
        this.stop = false;
        this.canStop = false;
        this.tt = new Array(TT_SIZE);
        this.killers = [];
        for (var i = 0; i < 64; i++) this.killers.push([0, 0]);
    }

    Searcher.prototype.order = function (moves, ttMove, ply) {
        var b = this.pos.b;
        var scored = [];
        var k = this.killers[ply] || [0, 0];
        for (var i = 0; i < moves.length; i++) {
            var m = moves[i];
            var cap = b[m >> 7];
            var sc;
            if (m === ttMove) sc = 1000000;
            else if (cap) sc = 100000 + VALUE[typeOf(cap)] * 10 - VALUE[typeOf(b[m & 127])] / 10;
            else if (m === k[0]) sc = 90000;
            else if (m === k[1]) sc = 80000;
            else sc = 0;
            scored.push({ m: m, s: sc });
        }
        scored.sort(function (x, y) { return y.s - x.s; });
        var out = [];
        for (var j = 0; j < scored.length; j++) out.push(scored[j].m);
        return out;
    };

    Searcher.prototype.timeUp = function () {
        if (!this.canStop) return false;
        if ((this.nodes & 1023) === 0 && now() > this.deadline) this.stop = true;
        return this.stop;
    };

    Searcher.prototype.quiesce = function (alpha, beta, ply) {
        this.nodes++;
        if (this.timeUp()) return 0;
        var pos = this.pos;
        var stand = pos.evaluate();
        if (stand >= beta) return stand;
        if (stand > alpha) alpha = stand;
        if (ply > 40) return stand;
        var moves = this.order(pos.gen(true), 0, Math.min(ply, 63));
        var me = pos.turn;
        for (var i = 0; i < moves.length; i++) {
            pos.make(moves[i]);
            if (pos.attacked(pos.kings[me], me ^ 1)) {
                pos.unmake();
                continue;
            }
            var sc = -this.quiesce(-beta, -alpha, ply + 1);
            pos.unmake();
            if (this.stop) return 0;
            if (sc >= beta) return sc;
            if (sc > alpha) alpha = sc;
        }
        return alpha;
    };

    Searcher.prototype.search = function (depth, alpha, beta, ply) {
        if (depth <= 0) return this.quiesce(alpha, beta, ply);
        this.nodes++;
        if (this.timeUp()) return 0;
        var pos = this.pos;

        // repetition inside the search line counts as a draw
        if (ply > 0) {
            for (var h = pos.hist.length - 2; h >= 0 && h >= pos.hist.length - 12; h -= 2) {
                if (pos.hist[h].hash === pos.hash) return 0;
            }
        }

        var slot = pos.hash & (TT_SIZE - 1);
        var e = this.tt[slot];
        var ttMove = 0;
        if (e && e.key === pos.hash) {
            ttMove = e.move;
            if (e.depth >= depth && ply > 0) {
                if (e.flag === 0) return e.score;
                if (e.flag === 1 && e.score >= beta) return e.score;
                if (e.flag === 2 && e.score <= alpha) return e.score;
            }
        }

        var alpha0 = alpha;
        var me = pos.turn;
        var moves = this.order(pos.gen(false), ttMove, Math.min(ply, 63));
        var legal = 0;
        var best = -MATE * 2;
        var bestMove = 0;
        for (var i = 0; i < moves.length; i++) {
            var m = moves[i];
            pos.make(m);
            if (pos.attacked(pos.kings[me], me ^ 1)) {
                pos.unmake();
                continue;
            }
            legal++;
            var givesCheck = pos.attacked(pos.kings[me ^ 1], me);
            var ext = (givesCheck && ply < 10) ? 1 : 0;
            var sc = -this.search(depth - 1 + ext, -beta, -alpha, ply + 1);
            pos.unmake();
            if (this.stop) return 0;
            if (sc > best) {
                best = sc;
                bestMove = m;
            }
            if (sc > alpha) alpha = sc;
            if (alpha >= beta) {
                if (!pos.b[m >> 7] && ply < 64) {
                    var kl = this.killers[ply];
                    if (kl[0] !== m) {
                        kl[1] = kl[0];
                        kl[0] = m;
                    }
                }
                break;
            }
        }
        if (!legal) return -MATE + ply; // no legal move: side to move loses
        var flag = best <= alpha0 ? 2 : (best >= beta ? 1 : 0);
        this.tt[slot] = { key: pos.hash, depth: depth, score: best, flag: flag, move: bestMove };
        return best;
    };

    /**
     * Choose a move.
     * opts: { level 1..5, rnd }
     * Returns { move, score, depth, nodes } (move 0 when no legal move).
     */
    var LEVELS = {
        1: { depth: 1, timeMs: 600, noise: 160 },
        2: { depth: 2, timeMs: 1200, noise: 50 },
        3: { depth: 3, timeMs: 2000, noise: 0 },
        4: { depth: 6, timeMs: 3500, noise: 0 },
        5: { depth: 10, timeMs: 6000, noise: 0 }
    };

    function bestMove(srcPos, opts) {
        opts = opts || {};
        var cfg = LEVELS[opts.level || 3] || LEVELS[3];
        var rnd = opts.rnd || Math.random;
        var timeMs = typeof opts.timeMs === 'number' ? opts.timeMs : cfg.timeMs;
        var maxDepth = opts.depth || cfg.depth;
        // search on a copy (keeps the history needed for repetition checks)
        var pos = new Position(srcPos.b, srcPos.turn);
        pos.hist = srcPos.hist.slice();
        pos.quiet = srcPos.quiet;
        var rootMoves = pos.legalMoves();
        if (!rootMoves.length) return { move: 0, score: -MATE, depth: 0, nodes: 0 };
        if (rootMoves.length === 1) return { move: rootMoves[0], score: 0, depth: 0, nodes: 0 };

        var s = new Searcher(pos, now() + timeMs);

        if (cfg.noise > 0) {
            // Weak levels: exact scores for every root move, plus noise.
            var bestM = rootMoves[0];
            var bestS = -Infinity;
            for (var i = 0; i < rootMoves.length; i++) {
                pos.make(rootMoves[i]);
                var sc = -s.search(maxDepth - 1, -MATE * 2, MATE * 2, 1);
                pos.unmake();
                var noisy = sc + (rnd() * 2 - 1) * cfg.noise;
                if (noisy > bestS) {
                    bestS = noisy;
                    bestM = rootMoves[i];
                }
            }
            return { move: bestM, score: bestS, depth: maxDepth, nodes: s.nodes };
        }

        var best = rootMoves[0];
        var bestScore = 0;
        var reached = 0;
        for (var depth = 1; depth <= maxDepth; depth++) {
            s.canStop = depth > 1;
            var alpha = -MATE * 2;
            var beta = MATE * 2;
            var iterBest = 0;
            var iterScore = -MATE * 2;
            var ordered = s.order(rootMoves, best, 0);
            for (var j = 0; j < ordered.length; j++) {
                pos.make(ordered[j]);
                var v = -s.search(depth - 1, -beta, -alpha, 1);
                pos.unmake();
                if (s.stop) break;
                if (v > iterScore) {
                    iterScore = v;
                    iterBest = ordered[j];
                }
                if (v > alpha) alpha = v;
            }
            if (s.stop) {
                // The previous best is searched first; any other move that completed
                // and beat it in this (partial) iteration is genuinely better.
                if (iterBest && iterBest !== best) {
                    best = iterBest;
                    bestScore = iterScore;
                }
                break;
            }
            best = iterBest;
            bestScore = iterScore;
            reached = depth;
            if (bestScore > MATE - 100) break; // found a mate
            if (now() > s.deadline) break;
        }
        return { move: best, score: bestScore, depth: reached, nodes: s.nodes };
    }

    function fromMoves(moves) {
        var pos = new Position();
        for (var i = 0; i < moves.length; i++) pos.make(moves[i]);
        return pos;
    }

    var Xiangqi = {
        RED: RED,
        BLACK: BLACK,
        K: K, A: A, B: B, N: N, R: R, C: C, P: P,
        MATE: MATE,
        sideOf: sideOf,
        typeOf: typeOf,
        Position: Position,
        initialBoard: initialBoard,
        bestMove: bestMove,
        fromMoves: fromMoves,
        LEVELS: LEVELS
    };

    root.Xiangqi = Xiangqi;
    if (typeof module !== 'undefined' && module.exports) module.exports = Xiangqi;

})(typeof window !== 'undefined' ? window : this);
