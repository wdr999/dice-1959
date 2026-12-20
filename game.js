/* One game, one roll at a time: a port of the play part of dice-baseball\engine.py.
   No pitching changes or substitutions (the replay has none: complete games, one
   lineup a series, no injuries). The pitcher bats ninth; no runner is put on
   second in extra innings.

   game = Game.create(data, gameNumber)
   game.act(type, die)   type is 'swing', 'bunt', 'code' or 'steal'; die() gives 1-6
   game.pending          the roll the game is waiting for: 'pa', 'code', 'steal', null

   A saved game is just the list of actions with their dice, so replaying the list
   rebuilds it exactly. */
(function (root) {
  'use strict';

  var Rules = typeof require === 'function' ? require('./rules.js') : root.Rules;

  var NAMES = {
    '1B': 'singles', '2B': 'doubles', '3B': 'triples', 'HR': 'homers',
    'BB': 'walks', 'HBP': 'is hit by a pitch', 'SO': 'strikes out',
    'FA': 'flies out (S)', 'FH': 'flies out (H)', 'FO': 'flies out (O)',
    'PO': 'pops out', 'LO': 'lines out', 'GF': 'grounds out (F)',
    'GD': 'grounds out (D)', 'GA': 'grounds out (A)', 'E': 'reaches on an error'
  };
  var LABELS = {
    '1B': 'SINGLE', '2B': 'DOUBLE', '3B': 'TRIPLE', 'HR': 'HOME RUN', 'BB': 'WALK',
    'HBP': 'HIT BY PITCH', 'SO': 'STRIKEOUT', 'FA': 'FLY S', 'FH': 'FLY H',
    'FO': 'FLY O', 'PO': 'POP OUT', 'LO': 'LINE OUT', 'GF': 'GROUND F',
    'GD': 'GROUND D', 'GA': 'GROUND A', 'E': 'ERROR', 'WP': 'WILD PITCH'
  };
  var FIELDERS = {
    P: 'pitcher', C: 'catcher', '1B': 'first baseman', '2B': 'second baseman',
    '3B': 'third baseman', SS: 'shortstop', LF: 'left fielder',
    CF: 'center fielder', RF: 'right fielder'
  };
  // the position behind each word hitTo() gives
  var SPOTS = { first: '1B', second: '2B', third: '3B', shortstop: 'SS', left: 'LF', center: 'CF', right: 'RF' };
  var BASE_WORDS = ['1st', '2nd', '3rd'];
  var SWITCH_NAMES = { HR: 'HR to 1B', '3B': '3B to 1B' };
  var ORDINAL = ['', '1st', '2nd', '3rd'];
  function ordinal(n) { return ORDINAL[n] || n + 'th'; }

  var ALL_DICE = [];
  for (var r = 1; r <= 6; r++)
    for (var w = 1; w <= 6; w++)
      for (var g = 1; g <= 6; g++) ALL_DICE.push('' + r + w + g);

  /* {'111': {result, range}, ...}; `code` is set on the last number of a coded line. */
  function diceTable(card) {
    var table = {};
    card.ranges.forEach(function (range) {
      var i = ALL_DICE.indexOf(range.lo), end = ALL_DICE.indexOf(range.hi);
      for (; i <= end; i++) table[ALL_DICE[i]] = { result: range.result, range: range };
      if (range.code) table[range.hi] = { result: range.result, range: range, code: range.code };
    });
    return table;
  }

  // where the ball went, from the green die: flavor only (RULES.md)
  function hitTo(result, green) {
    if (['GF', 'GD', 'GA', 'PO', 'LO'].indexOf(result) >= 0) {
      return ['shortstop', 'second', 'first', 'second', 'third', 'shortstop'][green - 1];
    }
    if (['FA', 'FH', 'FO'].indexOf(result) >= 0) {
      return ['left', 'left', 'center', 'center', 'right', 'right'][green - 1];
    }
    return null;
  }

  /* number is a game number in data.games, or a game's own description (the All-Star game):
     {num, round, away, home, allStar: true, teams: {team: {lineup, starter, relief}}}.
     A side with a `relief` man changes pitchers as the 6th inning begins. */
  var RELIEVE_IN = 6;

  function create(data, number) {
    var meta = typeof number === 'object' ? number
      : data.games.filter(function (x) { return x.num === number; })[0];

    function pitcherOf(id) {
      return {
        id: id, card: data.pitching[id], table: diceTable(data.pitching[id]),
        s: { outs: 0, H: 0, R: 0, ER: 0, BB: 0, SO: 0, HR: 0, HBP: 0, BF: 0, WP: 0, PB: 0 },
        decision: ''
      };
    }

    function side(team) {
      var t = meta.teams[team];
      var starter = pitcherOf(t.starter);
      return {
        team: team, name: data.names[team],
        lineup: t.lineup.map(function (entry) {
          var card = data.batting[entry[0]];
          return { id: entry[0], pos: entry[1], card: card, table: diceTable(card),
                   log: '', s: blankBatting() };
        }),
        pitcher: starter,
        pitchers: [starter],                       // everyone who pitched, in order
        bullpen: t.relief ? [t.relief] : [],       // ids still to come in
        next: 0, runs: 0, hits: 0, errors: 0, line: []
      };
    }

    var G = {
      meta: meta,
      sides: [side(meta.away), side(meta.home)],
      inning: 1, half: 0, outs: 0, bases: [null, null, null],
      pending: 'pa', waiting: null, over: false,
      win: null, loss: null, plays: [], last: null, alt: null
    };

    function blankBatting() {
      return { PA: 0, AB: 0, H: 0, '2B': 0, '3B': 0, HR: 0, BB: 0, HBP: 0, SO: 0,
               SB: 0, CS: 0, OOB: 0, RBI: 0, R: 0, SF: 0, SH: 0, GIDP: 0, ROE: 0 };
    }

    function bat() { return G.sides[G.half]; }
    function fld() { return G.sides[1 - G.half]; }
    G.bat = bat;
    G.fld = fld;
    G.batter = function () { return bat().lineup[bat().next]; };

    G.say = function (text, kind) {
      G.plays.push({ kind: kind || 'play', text: text, inning: G.inning, half: G.half });
    };

    function score() { return G.sides[0].runs + '-' + G.sides[1].runs; }

    function walkedOff() {
      return G.half === 1 && G.inning >= 9 && bat().runs > fld().runs;
    }

    function startHalf() {
      var f = fld();
      if (G.inning === RELIEVE_IN && f.bullpen.length) {
        var man = pitcherOf(f.bullpen.shift());
        f.pitcher = man;
        f.pitchers.push(man);
        G.say(f.name + ' bring in ' + man.card.name + ' to pitch.', 'change');
      }
      var b = bat();
      b.line.push(0);
      G.outs = 0;
      G.bases = [null, null, null];
      G.alt = { bases: [null, null, null], outs: 0, scored: [] };
      G.say((G.half ? 'Bottom' : 'Top') + ' of the ' + ordinal(G.inning) + ': ' + b.name, 'half');
    }

    function scoreRun(runner) {
      var before = bat().runs - fld().runs;
      bat().runs += 1;
      bat().line[bat().line.length - 1] += 1;
      runner.batter.s.R += 1;
      runner.batter.log += 'r';
      runner.pitcher.s.R += 1;
      if (before === 0) { G.win = bat().pitcher; G.loss = runner.pitcher; }
      else if (before === -1) { G.win = G.loss = null; }
    }

    /* The inning replayed on paper with errors as outs, for earned runs. */
    function retrace(play, isError) {
      var alt = G.alt;
      if (alt.outs >= 3) return;
      if (isError) { alt.outs += 1; return; }
      var p = play(alt.bases, alt.outs);
      alt.scored = alt.scored.concat(p.scored);
      alt.outs += p.outs;
      alt.bases = p.bases.slice();
    }

    function retraceSteal(runner, outcome) {
      var alt = G.alt;
      if (alt.outs >= 3 || alt.bases[0] !== runner || alt.bases[1]) return;
      alt.bases[0] = null;
      if (outcome === 'SB') alt.bases[1] = runner;
      else alt.outs += 1;
    }

    // the earned runs of this half inning so far
    G.earned = function () {
      return G.alt.scored.slice(0, bat().line[bat().line.length - 1]);
    };

    function chargeEarned() {
      G.earned().forEach(function (runner) { runner.pitcher.s.ER += 1; });
    }

    function finish() {
      var v = G.sides[0], h = G.sides[1];
      var winner = v.runs > h.runs ? v : h;
      var loser = winner === v ? h : v;
      if (meta.allStar && G.win && G.loss) {
        // with two pitchers each, the man on the mound when the winning lead was taken
        G.win.decision = 'W';
        G.loss.decision = 'L';
      } else {
        winner.pitcher.decision = 'W';
        loser.pitcher.decision = 'L';
      }
      G.over = true;
      G.pending = null;
      G.say('Final: ' + v.name + ' ' + v.runs + ', ' + h.name + ' ' + h.runs, 'final');
    }

    /* After any roll: move on to the next half inning, or end the game. */
    function advance() {
      if (G.over || G.pending !== 'pa') return;
      if (G.outs < 3 && !walkedOff()) return;
      chargeEarned();
      var v = G.sides[0], h = G.sides[1];
      if (G.half === 0) {
        if (G.inning >= 9 && h.runs > v.runs) return finish();
        G.half = 1;
      } else {
        if (G.inning >= 9 && h.runs !== v.runs) return finish();
        G.half = 0;
        G.inning += 1;
      }
      startHalf();
    }

    function baseText() {
      var on = [];
      G.bases.forEach(function (r, i) {
        if (r) on.push(BASE_WORDS[i] + ': ' + r.batter.card.last);
      });
      return on.length ? '  [' + on.join(', ') + ']' : '';
    }

    function scoredText(scored) {
      if (!scored.length) return '';
      return ' ' + scored.map(function (r) { return r.batter.card.name; }).join(', ') +
        (scored.length === 1 ? ' scores.' : ' score.');
    }

    // the game ends at the winning run, except on a home run
    function trim(scored, result) {
      if (G.half === 1 && G.inning >= 9 && result !== 'HR' && bat().runs + scored.length > fld().runs) {
        return scored.slice(0, fld().runs - bat().runs + 1);
      }
      return scored;
    }

    // " (Name)" of the man playing that position in the field
    function fielder(pos) {
      if (pos === 'P') return ' (' + fld().pitcher.card.name + ')';
      var man = fld().lineup.filter(function (b) { return b.pos === pos; })[0];
      return man ? ' (' + man.card.name + ')' : '';
    }

    // Official scoring: on a game-ending hit that is not a homer, the batter gets only
    // as many bases as the man who scored the winning run advanced.
    function walkOffHit(result, bases, scored) {
      var hits = ['1B', '2B', '3B'];
      var ends = G.half === 1 && G.inning >= 9 && bat().runs + scored.length > fld().runs;
      if (!ends || hits.indexOf(result) < 0) return result;
      var advanced = 3 - bases.indexOf(scored[scored.length - 1]);
      return hits[Math.min(hits.indexOf(result) + 1, advanced) - 1];
    }

    function errorBy(card, die) {
      var number = '' + die() + die();
      var row = card.errorTable.filter(function (x) {
        return x.chances && x.lo <= number && number <= x.hi;
      })[0];
      return { dice: number, fielder: FIELDERS[row.pos] + fielder(row.pos) };
    }

    /* ---------------------------------------------------- the plate appearance */
    function swing(die) {
      var batter = G.batter(), pitcher = fld().pitcher;
      var dice = [die(), die(), die()];
      var number = dice.join('');
      var onBatter = dice[0] <= 3;
      var holder = onBatter ? batter : pitcher;
      var cell = holder.table[number];
      var shown = {
        dice: dice, number: number, card: holder.card.name, onBatter: onBatter,
        line: cell.range, label: LABELS[cell.result], extra: null
      };
      G.last = shown;
      if (cell.result === 'WP') return wild(number, cell.range);
      if (cell.code) {
        G.waiting = { dice: dice, onBatter: onBatter, fly: cell.result, code: cell.code };
        G.pending = 'code';
        shown.label = LABELS[cell.result] + ' or ' + LABELS[cell.code.hit] + '?';
        return;
      }
      finishPA(cell.result, dice, onBatter, '', die);
    }

    function codeRoll(die) {
      var wait = G.waiting;
      var roll = die();
      var made = roll >= wait.code.need;
      var result = made ? wait.code.hit : wait.fly;
      var tag = (wait.code.hit === 'HR' ? 'H' : 'T') + wait.code.need;
      G.waiting = null;
      G.pending = 'pa';
      G.last.extra = { die: roll, tag: tag };
      G.last.label = LABELS[result];
      finishPA(result, wait.dice, wait.onBatter, ' (Extra die ' + roll + ' on ' + tag + '.)', die);
    }

    function wild(number, range) {
      var side = fld();
      if (!G.bases.some(Boolean)) {
        G.last.label = 'WILD PITCH / PASSED BALL';
        G.last.note = 'Bases empty: swing again.';
        return;
      }
      var play = Rules.wildPitch(G.bases);
      var passed = number === range.hi;          // the last number is the passed ball
      side.pitcher.s[passed ? 'PB' : 'WP'] += 1;
      play.scored.forEach(scoreRun);
      G.bases = play.bases.slice();
      var alt = G.alt;
      // official scoring: the inning on paper is replayed without passed balls
      if (alt.outs < 3 && !passed) {
        var moved = Rules.wildPitch(alt.bases);
        alt.scored = alt.scored.concat(moved.scored);
        alt.bases = moved.bases.slice();
      }
      G.last.label = passed ? 'PASSED BALL' : 'WILD PITCH';
      G.last.note = 'Runners move up. Swing again.';
      G.say((passed ? 'Passed ball' : 'Wild pitch') + ': runners move up one base.' +
        scoredText(play.scored) + baseText());
    }

    function finishPA(result, dice, onBatter, extra, die) {
      var batter = G.batter(), pitcher = fld().pitcher;
      var fielding = fld();
      var switches = batter.card.switch || [];
      if (!onBatter && switches.indexOf(result) >= 0) {
        extra += ' (Switch ' + SWITCH_NAMES[result] + '.)';
        G.last.note = 'Switch: ' + SWITCH_NAMES[result];
        result = '1B';
        G.last.label = LABELS['1B'];
      }
      var runner = { batter: batter, pitcher: pitcher, fast: batter.card.speed === 'F' };
      var outsBefore = G.outs, basesBefore = G.bases;
      var green = dice[2];
      var p = Rules.resolve(result, basesBefore, outsBefore, runner, green);
      if (result === '1B' || result === '2B' || result === 'GA') {
        var normal = Rules.resolve(result, basesBefore, outsBefore, runner, result === 'GA' ? 1 : 6);
        if (!same(normal.bases, p.bases) || !same(normal.scored, p.scored)) {
          extra += ' (Green ' + green + ': ' + (result === 'GA' ? 'runners hold' : 'extra base') + '.)';
        }
      }
      retrace(function (b, o) { return Rules.resolve(result, b, o, runner, green); }, result === 'E');
      if (p.forceSwap) runner.pitcher = p.forceSwap.pitcher;

      var scored = trim(p.scored, result);
      var credit = walkOffHit(result, basesBefore, scored);
      if (credit !== result) {
        var note = 'Walk-off: the ' + LABELS[result].toLowerCase() + ' counts as a ' + LABELS[credit].toLowerCase() + '.';
        extra += ' (' + note + ')';
        G.last.note = note;
        G.last.label = LABELS[credit];
      }
      record(batter, pitcher, fielding, credit, p, scored);
      bat().next = (bat().next + 1) % 9;
      scored.forEach(scoreRun);
      if (result === 'HR') batter.log = batter.log.replace(/4(b*)r$/, '4r$1');
      G.outs += p.outs;
      pitcher.s.outs += p.outs;
      G.bases = p.bases.slice();

      var text = describe(batter, credit, p, scored, green);
      if (result === 'E') {
        var error = errorBy(pitcher.card, die);
        text = text.replace(' reaches on an error.',
          ' reaches on an error by the ' + error.fielder + ', roll ' + error.dice + '.');
      }
      G.last.text = text + extra;
      G.say(text + extra);

      if (Rules.stealRollAllowed(result, p, G.outs) && !walkedOff()) {
        G.pending = 'steal';
        G.waiting = { reachedBy: result };
      }
    }

    function same(a, b) {
      return a.length === b.length && a.every(function (x, i) { return x === b[i]; });
    }

    function describe(batter, result, p, scored, green) {
      var name = batter.card.name;
      var text = name + ' ' + NAMES[result] + '.';
      var where = hitTo(result, green);
      var who = where ? fielder(SPOTS[where]) : '';
      if (where) {
        var toOutfield = ['FA', 'FH', 'FO'].indexOf(result) >= 0;
        text = name + ' ' + NAMES[result] + ' to ' + where + (toOutfield ? ' field' : '') + who + '.';
      }
      if (result === 'GD' && p.outs === 2) text = name + ' grounds into a double play to ' + where + who + '.';
      if (result === 'FO' && p.outs === 2) {
        text = name + ' flies out to ' + where + ' field' + who + ' and the runner is thrown out at home.';
      }
      if (p.forceSwap) {
        text = name + ' grounds into a force to ' + where + who + '. ' +
          p.forceSwap.batter.card.name + ' is forced out at second.';
      }
      text += scoredText(scored);
      if (p.outs) text += ' ' + (G.outs) + ' out.';
      if (G.outs < 3) text += baseText();
      return text;
    }

    function record(batter, pitcher, fielding, result, p, scored) {
      var b = batter.s, q = pitcher.s;
      var isHit = Rules.HITS.indexOf(result) >= 0;
      b.PA += 1;
      q.BF += 1;
      var sacFly = result === 'FA' && scored.length > 0;
      if (result !== 'BB' && result !== 'HBP' && !sacFly) b.AB += 1;
      if (isHit) { b.H += 1; q.H += 1; bat().hits += 1; }
      if (['2B', '3B', 'HR', 'BB', 'HBP', 'SO'].indexOf(result) >= 0) b[result] += 1;
      if (['HR', 'BB', 'HBP', 'SO'].indexOf(result) >= 0) q[result] += 1;
      var rbi = Rules.RBI_RESULTS.indexOf(result) >= 0 ? scored.length : 0;
      b.RBI += rbi;
      if (sacFly) b.SF += 1;
      if (result === 'GD' && p.outs === 2) b.GIDP += 1;
      if (result === 'E') { fielding.errors += 1; b.ROE += 1; }

      // the scorebook letter for the DataEntry sheet
      var code;
      if (isHit) code = { '1B': '1', '2B': '2', '3B': '3', HR: '4' }[result];
      else if (result === 'BB') code = 'w';
      else if (result === 'HBP') code = 'h';
      else if (result === 'SO') code = 'k';
      else if (result === 'E') code = 'e';
      else if (sacFly) code = 'a';
      else if (result === 'GD' && p.outs === 2) code = 'd';
      else if (p.forceSwap) code = 'f';
      else code = 'o';
      batter.log += code + new Array(rbi + 1).join('b');
    }

    /* ---------------------------------------------------- bunt and steal */
    G.canBunt = function () {
      return !G.over && G.pending === 'pa' && G.outs < 2 && G.bases.some(Boolean);
    };

    function buntRoll(die) {
      var batter = G.batter(), pitcher = fld().pitcher;
      var dice = [die(), die()];
      var number = dice.join('');
      var grades = batter.card.bunt;
      var within = function (range) { return range && range[0] <= number && number <= range[1]; };
      var kind = within(grades.sacRange) ? 'SAC' : (within(grades.leadRange) ? 'LD' : 'PO');
      var runner = { batter: batter, pitcher: pitcher, fast: batter.card.speed === 'F' };
      var p = Rules.bunt(kind, G.bases, G.outs, runner);
      retrace(function (b, o) { return Rules.bunt(kind, b, o, runner); }, false);
      if (p.forceSwap) runner.pitcher = p.forceSwap.pitcher;
      var scored = trim(p.scored, kind);

      var s = batter.s, q = pitcher.s;
      s.PA += 1; q.BF += 1;
      if (kind === 'SAC') { s.SH += 1; s.RBI += scored.length; batter.log += 'a' + new Array(scored.length + 1).join('b'); }
      else { s.AB += 1; batter.log += kind === 'LD' ? 'f' : 'o'; }
      bat().next = (bat().next + 1) % 9;
      scored.forEach(scoreRun);
      G.outs += p.outs;
      q.outs += p.outs;
      var out = p.forceSwap;
      G.bases = p.bases.slice();

      var name = batter.card.name, text, label;
      if (kind === 'SAC') { text = name + ' sacrifices.'; label = 'SACRIFICE'; }
      else if (kind === 'PO') { text = name + ' pops up the bunt.'; label = 'BUNT POP OUT'; }
      else {
        text = name + ' bunts: ' + out.batter.card.name + ' is thrown out, batter safe at first.';
        label = 'LEAD RUNNER OUT';
      }
      text += scoredText(scored) + ' ' + G.outs + ' out.' + (G.outs < 3 ? baseText() : '');
      G.last = { dice: dice, number: number, card: name, onBatter: true, label: label, text: text, bunt: true };
      G.say(text);
    }

    function stealRoll(die) {
      var runner = G.bases[0];
      var st = runner.batter.card.steal;
      var dice = [die(), die()];
      var index = (dice[0] - 1) * 6 + dice[1] - 1;
      var outcome = Rules.stealOutcome(index, st.sb, st.cs);
      var reachedBy = G.waiting.reachedBy;
      G.waiting = null;
      G.pending = 'pa';
      var name = runner.batter.card.name;
      G.last = { dice: dice, number: dice.join(''), card: name, onBatter: true, steal: true };
      if (!outcome) {
        G.last.label = 'STAYS PUT';
        G.last.text = name + ' stays at first.';
        return;
      }
      retraceSteal(runner, outcome);
      G.bases[0] = null;
      runner.batter.s[outcome] += 1;
      var text;
      if (outcome === 'SB') {
        G.bases[1] = runner;
        runner.batter.log += 's';
        text = name + ' steals second.';
        G.last.label = 'STOLEN BASE';
      } else {
        G.outs += 1;
        fld().pitcher.s.outs += 1;
        text = (outcome === 'CS' ? name + ' is caught stealing.'
          : Rules.oobStory(name, dice.join(''), reachedBy)) + ' ' + G.outs + ' out.';
        G.last.label = outcome === 'CS' ? 'CAUGHT STEALING' : 'OUT ON THE BASES';
      }
      G.last.text = text;
      G.say(text, 'steal');
    }

    var ACTIONS = { swing: ['pa', swing], bunt: ['pa', buntRoll], code: ['code', codeRoll], steal: ['steal', stealRoll] };

    G.act = function (type, die) {
      var action = ACTIONS[type];
      if (G.over || !action || G.pending !== action[0]) throw new Error('cannot ' + type + ' now');
      if (type === 'bunt' && !G.canBunt()) throw new Error('cannot bunt now');
      action[1](die);
      G.score = score();
      advance();
    };

    /* Run one action and keep its dice, for saving. */
    G.roll = function (type, die) {
      var used = [];
      G.act(type, function () { var d = die(); used.push(d); return d; });
      return { t: type, d: used };
    };

    G.score = score();
    startHalf();
    return G;
  }

  function replay(data, number, actions) {
    var game = create(data, number);
    actions.forEach(function (a) {
      var i = 0;
      game.act(a.t, function () {
        if (i >= a.d.length) throw new Error('saved game does not match');
        return a.d[i++];
      });
    });
    return game;
  }

  /* The finished game as DataEntry rows. */
  function resultRows(game) {
    var rows = [];
    game.sides.forEach(function (side) {
      side.lineup.forEach(function (b) {
        rows.push({ id: b.id, team: side.team, pos: b.pos, log: b.log, ip: null, er: null, dec: null });
      });
      side.pitchers.forEach(function (p) {
        var row = { id: p.id, team: side.team, pos: 'SP', log: '', ip: p.s.outs / 3, er: p.s.ER,
                    dec: p.decision.toLowerCase() };
        // the pitching lines the batters' logs cannot give when two men pitch
        if (game.meta.allStar) { row.h = p.s.H; row.r = p.s.R; row.bb = p.s.BB; row.so = p.s.SO; }
        rows.push(row);
      });
    });
    return rows;
  }

  var api = { create: create, replay: replay, resultRows: resultRows, diceTable: diceTable, LABELS: LABELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Game = api;
})(this);
