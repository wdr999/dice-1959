/* The baserunning rules: a port of dice-baseball\rules.py. Nothing random happens
   here. Bases are [first, second, third]; each is null or a runner object with
   a `fast` flag. */
(function (root) {
  'use strict';

  var HITS = ['1B', '2B', '3B', 'HR'];
  var RBI_RESULTS = HITS.concat(['BB', 'HBP', 'GF', 'GA', 'FA']);

  // green die faces that give the extra base: [0-1 outs, 2 outs]
  var SECOND_SCORES_ON_SINGLE = [[1, 2, 3], [1, 2, 3, 4]];
  var FIRST_TO_THIRD_ON_SINGLE = [[1, 2], [1, 2]];
  var FIRST_SCORES_ON_DOUBLE = [[1, 2], [1, 2, 3]];
  var GROUND_A_HOLD = [5, 6];
  var OOB_FROM = 34;                     // dice 65 and 66

  function takes(faces, outs, green) {
    if (green === null || green === undefined) return outs === 2;
    return faces[outs === 2 ? 1 : 0].indexOf(green) >= 0;
  }

  function wildPitch(bases) {
    return {
      bases: [null, bases[0], bases[1]],
      scored: bases[2] ? [bases[2]] : [],
      outs: 0
    };
  }

  function resolve(result, bases, outs, batter, green) {
    var r1 = bases[0], r2 = bases[1], r3 = bases[2];
    var two = outs === 2;

    function play(next, scored, retired, batterBase, forceSwap) {
      retired = (retired || []).filter(Boolean);
      scored = (scored || []).filter(Boolean);
      batterBase = batterBase || 0;
      // no run scores on an out that ends the inning
      if (batterBase === 0 && outs + retired.length >= 3) scored = [];
      return {
        bases: next.slice(), scored: scored, outs: retired.length,
        batterBase: batterBase, forceSwap: forceSwap || null
      };
    }
    function batterOut() { return play(bases, [], [batter]); }

    if (result === 'HR') return play([null, null, null], [r3, r2, r1, batter], [], 4);
    if (result === '3B') return play([null, null, batter], [r3, r2, r1], [], 3);
    if (result === '2B') {
      if (takes(FIRST_SCORES_ON_DOUBLE, outs, green)) {
        return play([null, batter, null], [r3, r2, r1], [], 2);
      }
      return play([null, batter, r1], [r3, r2], [], 2);
    }
    if (result === '1B') {
      var scores2 = !!r2 && (takes(SECOND_SCORES_ON_SINGLE, outs, green) || r2.fast);
      var takes3 = !!r1 && takes(FIRST_TO_THIRD_ON_SINGLE, outs, green);
      var second = takes3 ? null : r1;
      var third = takes3 ? r1 : (scores2 ? null : r2);
      return play([batter, second, third], [r3, scores2 ? r2 : null], [], 1);
    }
    if (result === 'E') return play([batter, r1, r2], [r3], [], 1);
    if (result === 'BB' || result === 'HBP') {
      if (!r1) return play([batter, r2, r3], [], [], 1);
      if (!r2) return play([batter, r1, r3], [], [], 1);
      return play([batter, r1, r2], [r3], [], 1);
    }
    if (result === 'SO' || result === 'FH' || result === 'PO' || result === 'LO') return batterOut();
    if (result === 'FA') {
      if (!r3 || two) return batterOut();
      return play([r1, r2, null], [r3], [batter]);
    }
    if (result === 'FO') {
      if (!r3 || two) return batterOut();
      return play([r1, r2, null], [], [batter, r3]);
    }
    if (result === 'GA') {
      if (two) return batterOut();
      if (GROUND_A_HOLD.indexOf(green) >= 0 && (!r1 || !r2)) {
        var held = !r2 ? [null, r1, r3] : [r1, r2, r3];
        return play(held, [], [batter]);
      }
      return play([null, r1, r2], [r3], [batter]);
    }
    if (result === 'GD') {
      if (!r1 || two) return batterOut();
      return play([null, null, r2], outs === 0 ? [r3] : [], [batter, r1]);
    }
    if (result === 'GF') {
      if (!r1 || two) return batterOut();
      // the force is always at second: the runner from first is out
      var third2 = !r2 ? r3 : r2;
      var scored2 = !r2 ? [] : [r3];
      return play([batter, null, third2], scored2, [r1], 1, r1);
    }
    throw new Error('unknown result ' + result);
  }

  /* Sacrifice bunt (RULES.md). kind is 'SAC', 'PO' or 'LD'. */
  function bunt(kind, bases, outs, batter) {
    var r1 = bases[0], r2 = bases[1], r3 = bases[2];
    var any = !!(r1 || r2 || r3);
    var out = { bases: bases.slice(), scored: [], outs: 1, batterBase: 0, forceSwap: null };
    if (kind === 'PO' || !any) return out;
    if (kind === 'SAC') {
      out.bases = [null, r1, r2];
      out.scored = (r3 && outs + 1 < 3) ? [r3] : [];
      return out;
    }
    // LD: the lead runner is out, the batter is safe, the others move up one
    var lead = r3 ? 2 : (r2 ? 1 : 0);
    var next = [batter, null, null];
    for (var i = 0; i < lead; i++) {
      if (bases[i]) next[i + 1] = bases[i];
    }
    out.bases = next;
    out.batterBase = 1;
    out.forceSwap = bases[lead];
    return out;
  }

  function stealRollAllowed(result, play, outsAfter) {
    return (result === '1B' || result === 'BB') && play.batterBase === 1 &&
      !play.bases[1] && outsAfter < 3;
  }

  function stealOutcome(index, sb, cs) {
    if (index < sb) return 'SB';
    if (index < sb + cs) return 'CS';
    if (index >= OOB_FROM) return 'OOB';
    return null;
  }

  function oobStory(name, dice, reachedBy) {
    if (dice === '65') return name + ' is picked off first.';
    if (reachedBy === '1B') return name + ' is thrown out at second trying to stretch the hit.';
    return name + ' strays off first and is tagged out in a rundown.';
  }

  var api = {
    HITS: HITS, RBI_RESULTS: RBI_RESULTS, resolve: resolve, bunt: bunt,
    wildPitch: wildPitch, stealRollAllowed: stealRollAllowed,
    stealOutcome: stealOutcome, oobStory: oobStory
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Rules = api;
})(this);
