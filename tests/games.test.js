// Unit tests for the mini game engines (Node / Jest — not shipped to Kindle,
// so modern syntax is fine here).
const TicTacToe = require('../js/game-tictactoe.js');
const Caro = require('../js/game-caro.js');
const Go = require('../js/game-go.js');
const Xiangqi = require('../js/game-xiangqi.js');
const Sudoku = require('../js/game-sudoku.js');
const SudokuBank = require('../js/game-sudoku-bank.js');
const Minesweeper = require('../js/game-minesweeper.js');

function seeded(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Tic-tac-toe', () => {
  test('detects wins and draws', () => {
    expect(TicTacToe.result(['X', 'X', 'X', '', 'O', 'O', '', '', '']).winner).toBe('X');
    expect(TicTacToe.result(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X']).winner).toBe('draw');
  });

  test('hard bot never loses against every possible opponent line', () => {
    // exhaustive: opponent tries every move, bot plays level 3
    function explore(board, botSide) {
      const r = TicTacToe.result(board);
      if (r.winner) return r.winner !== (botSide === 'X' ? 'O' : 'X');
      const turn = TicTacToe.turnOf(board);
      if (turn === botSide) {
        const m = TicTacToe.bestMove(board, botSide, 3, seeded(1));
        const b = board.slice();
        b[m] = botSide;
        return explore(b, botSide);
      }
      return TicTacToe.empties(board).every((i) => {
        const b = board.slice();
        b[i] = turn;
        return explore(b, botSide);
      });
    }
    const empty = ['', '', '', '', '', '', '', '', ''];
    expect(explore(empty, 'X')).toBe(true);
    expect(explore(empty, 'O')).toBe(true);
  });
});

describe('Caro', () => {
  const size = 13;
  function place(cells, p) {
    const b = Caro.createBoard(size);
    cells.forEach(([r, c, v]) => { b[r * size + c] = v || p; });
    return b;
  }

  test('five in a row wins (free rule)', () => {
    const b = place([[5, 2], [5, 3], [5, 4], [5, 5], [5, 6]], 1);
    expect(Caro.checkWin(b, size, 5, 6, 'free')).toHaveLength(5);
  });

  test('blocked-both-ends rule rejects a five blocked by the opponent', () => {
    const b = place([[5, 1, 2], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6], [5, 7, 2]], 1);
    expect(Caro.checkWin(b, size, 5, 4, 'blocked')).toBeNull();
    expect(Caro.checkWin(b, size, 5, 4, 'free')).not.toBeNull();
  });

  test('board edge does not count as a block', () => {
    const b = place([[5, 0], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5, 2]], 1);
    expect(Caro.checkWin(b, size, 5, 2, 'blocked')).not.toBeNull();
  });

  test('bot completes its own four and blocks an open four', () => {
    let b = place([[6, 3], [6, 4], [6, 5], [6, 6]], 2);
    b[0] = 1;
    const win = Caro.bestMove(b, size, 2, 2, 'free', seeded(2));
    expect([6 * size + 2, 6 * size + 7]).toContain(win);

    b = place([[3, 3], [3, 4], [3, 5], [3, 6]], 1);
    b[10 * size + 10] = 2;
    const block = Caro.bestMove(b, size, 2, 3, 'free', seeded(3));
    expect([3 * size + 2, 3 * size + 7]).toContain(block);
  });
});

describe('Go', () => {
  test('captures a stone and records the capture', () => {
    const bd = new Go.Board(9);
    const p = (r, c) => bd.pt(r, c);
    bd.play(p(0, 1), 1);
    bd.play(p(0, 0), 2);
    expect(bd.play(p(1, 0), 1)).toBe(true);
    expect(bd.b[p(0, 0)]).toBe(0);
    expect(bd.caps[1]).toBe(1);
  });

  test('suicide is illegal', () => {
    const bd = new Go.Board(9);
    const p = (r, c) => bd.pt(r, c);
    bd.play(p(0, 1), 1);
    bd.play(p(5, 5), 2);
    bd.play(p(1, 0), 1);
    expect(bd.isLegal(p(0, 0), 2)).toBe(false);
  });

  test('simple ko forbids immediate recapture', () => {
    const bd = new Go.Board(9);
    const p = (r, c) => bd.pt(r, c);
    // classic ko shape around (1,1)/(1,2)
    [[0, 1], [1, 0], [2, 1]].forEach(([r, c]) => bd.play(p(r, c), 1) || null);
    bd.toPlay = 2;
    [[0, 2], [2, 2], [1, 3]].forEach(([r, c]) => { bd.play(p(r, c), 2); });
    bd.play(p(1, 2), 1); // black stone that will be captured
    expect(bd.play(p(1, 1), 2)).toBe(true); // white captures at (1,2)
    expect(bd.b[p(1, 2)]).toBe(0);
    expect(bd.play(p(1, 2), 1)).toBe(false); // ko
  });

  test('area scoring with komi', () => {
    const bd = new Go.Board(9);
    for (let r = 0; r < 9; r++) bd.play(bd.pt(r, 4), 1);
    const s = bd.score({}, 7.5);
    expect(s.black).toBe(81);
    expect(s.diff).toBeCloseTo(73.5);
  });

  test('bot returns a legal move (sync, Medium)', () => {
    const bd = Go.replay(9, [40, 41, 30]);
    let res = null;
    Go.think(bd, { level: 2, moveNo: 3, rnd: seeded(4), sync: true }, (r) => { res = r; });
    expect(res).not.toBeNull();
    expect(res.move === Go.PASS || bd.isLegal(res.move, bd.toPlay)).toBe(true);
  });
});

describe('Xiangqi', () => {
  function perft(pos, depth) {
    if (depth === 0) return 1;
    const moves = pos.legalMoves();
    if (depth === 1) return moves.length;
    let n = 0;
    for (const m of moves) {
      pos.make(m);
      n += perft(pos, depth - 1);
      pos.unmake();
    }
    return n;
  }

  test('perft from the initial position matches known values', () => {
    const pos = new Xiangqi.Position();
    expect(perft(pos, 1)).toBe(44);
    expect(perft(pos, 2)).toBe(1920);
    expect(perft(pos, 3)).toBe(79666);
  });

  test('flying general: kings may not face each other on an open file', () => {
    // black king e0 (idx 4), red king d9 (idx 84), red rook e5 (idx 49) screens the e-file
    const b = new Array(90).fill(0);
    b[4] = Xiangqi.K | 8;
    b[84] = Xiangqi.K;
    b[49] = Xiangqi.R;
    const pos = new Xiangqi.Position(b, Xiangqi.RED);
    expect(pos.legalMoves().some((m) => (m & 127) === 84 && (m >> 7) === 85)).toBe(true);
    // without the screen, d9 -> e9 would face the black king: illegal
    b[49] = 0;
    const pos2 = new Xiangqi.Position(b, Xiangqi.RED);
    expect(pos2.legalMoves().some((m) => (m & 127) === 84 && (m >> 7) === 85)).toBe(false);
  });

  test('bot finds a mate in one', () => {
    // Black king e0 hemmed in by its own horses on d0/f0.
    // Red soldier e2 -> e1 gives check, protected by the red rook on e5: mate.
    const b = new Array(90).fill(0);
    b[4] = Xiangqi.K | 8;
    b[3] = Xiangqi.N | 8;
    b[5] = Xiangqi.N | 8;
    b[22] = Xiangqi.P;   // red soldier e2
    b[49] = Xiangqi.R;   // red rook e5
    b[85] = Xiangqi.K;   // red king f9
    const pos = new Xiangqi.Position(b, Xiangqi.RED);
    const res = Xiangqi.bestMove(pos, { level: 4, timeMs: 3000 });
    pos.make(res.move);
    const st = pos.status();
    expect(st.over).toBe(true);
    expect(st.reason).toBe('checkmate');
    expect(st.winner).toBe(Xiangqi.RED);
  });
});

describe('Sudoku', () => {
  test('every bank puzzle has exactly one solution', () => {
    ['easy', 'medium', 'hard'].forEach((lvl) => {
      expect(SudokuBank[lvl].length).toBeGreaterThan(10);
      SudokuBank[lvl].forEach((s) => {
        expect(Sudoku.solve(Sudoku.parse(s), 2).count).toBe(1);
      });
    });
  });

  test('transformed puzzles stay valid and consistent with their solution', () => {
    const rnd = seeded(5);
    for (let k = 0; k < 20; k++) {
      const g = Sudoku.newGame(SudokuBank, 'hard', rnd);
      expect(Object.keys(Sudoku.conflicts(g.solution))).toHaveLength(0);
      g.puzzle.forEach((v, i) => { if (v) expect(v).toBe(g.solution[i]); });
      expect(Sudoku.solve(g.puzzle, 2).count).toBe(1);
    }
  });

  test('easy puzzles are solvable with singles only', () => {
    SudokuBank.easy.forEach((s) => {
      expect(Sudoku.gradeSingles(Sudoku.parse(s)).solved).toBe(true);
    });
  });
});

describe('Minesweeper', () => {
  test('first dig is always safe and opens an area', () => {
    for (let seed = 1; seed < 30; seed++) {
      const st = Minesweeper.create(9, 9, 10);
      const res = Minesweeper.reveal(st, 40, seeded(seed));
      expect(res.boom).toBe(false);
      expect(st.mine.reduce((a, b) => a + b, 0)).toBe(10);
      Minesweeper.neighbors(st, 40).forEach((n) => expect(st.mine[n]).toBe(0));
      expect(res.opened.length).toBeGreaterThanOrEqual(1);
    }
  });

  test('chord opens neighbours when flags match and win is detected', () => {
    const st = Minesweeper.create(3, 3, 1);
    st.placed = true;
    st.mine[0] = 1;
    Minesweeper.reveal(st, 4);
    Minesweeper.toggleFlag(st, 0);
    const res = Minesweeper.chord(st, 4);
    expect(res.boom).toBe(false);
    expect(Minesweeper.isWon(st)).toBe(true);
  });
});
