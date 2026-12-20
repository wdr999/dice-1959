/* The All-Star game, after round 20: East against West. A port of the 1963 league's
   prototype (fictional-6team-scoresheets\allstar.py), with a designated hitter added.

   The sides are the east half and the west half of the teams by city longitude. Each side:
     * one hitter at each of C 1B 2B 3B SS LF CF RF: the leader-eligible man with the best OPS
       whose main position (most games started there) is that spot;
     * a designated hitter: the best OPS of the side's other leader-eligible hitters;
     * two pitchers, the best average of the wins rank and the ERA rank among the leader-eligible
       arms of the league. The better one pitches innings 1-5, the other the 6th on;
     * every team has at least one all-star: a team with none gets its closest candidate, who
       sits on the bench.
   Only games through round 20 count. Nothing here is recorded as a game of the season. */
(function (root) {
  'use strict';

  var Stats = typeof require === 'function' ? require('./stats.js') : root.Stats;

  var AFTER_ROUND = 20;
  var FIELD = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
  // [city, degrees of longitude WEST: bigger is further west]
  var CITY = {
    WS1: ['Washington', 77.04], PIT: ['Pittsburgh', 80.00], CLE: ['Cleveland', 81.69],
    DET: ['Detroit', 83.05], ML1: ['Milwaukee', 87.91], SFN: ['San Francisco', 122.42]
  };

  function split(teams) {
    teams.forEach(function (t) { if (!CITY[t]) throw new Error('No city longitude for ' + t); });
    var ordered = teams.slice().sort(function (a, b) { return CITY[a][1] - CITY[b][1]; });
    var half = Math.floor(ordered.length / 2);
    return { East: ordered.slice(0, half), West: ordered.slice(half) };
  }

  /* {id: value} -> {id: rank}, ties sharing the best rank (1, 2, 2, 4) */
  function ranks(items, key, biggerIsBetter) {
    var sorted = items.slice().sort(function (a, b) { return biggerIsBetter ? key(b) - key(a) : key(a) - key(b); });
    var out = {}, previous = null, rank = 0;
    sorted.forEach(function (item, i) {
      if (key(item) !== previous) { rank = i + 1; previous = key(item); }
      out[item.id] = rank;
    });
    return out;
  }

  function byText(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function hitterOrder(a, b) { return (b.ops - a.ops) || (b.AB - a.AB) || byText(a.id, b.id); }
  function pitcherOrder(a, b) {
    return (a.avgRank - b.avgRank) || (a.era - b.era) || (b.W - a.W) || byText(a.id, b.id);
  }
  function pct(x) { return Stats.avg(Math.round(x * 1000), 1000); }

  /* Everyone's season so far, from the finished games of rounds 1-20. */
  function candidates(finished, data) {
    var games = finished.filter(function (g) { return g.round <= AFTER_ROUND; });
    var all = Stats.leaders(games, data.teams.length);
    var started = {};
    games.forEach(function (game) {
      game.rows.forEach(function (row) {
        if (FIELD.indexOf(row.pos) < 0) return;
        var at = started[row.id] || (started[row.id] = {});
        at[row.pos] = (at[row.pos] || 0) + 1;
      });
    });

    var hitters = {};
    all.batters.forEach(function (b) {
      var at = started[b.id];
      if (!at) return;                                   // a pitcher at bat, never in the field
      var main = FIELD.slice().sort(function (p, q) { return (at[q] || 0) - (at[p] || 0) || FIELD.indexOf(p) - FIELD.indexOf(q); })[0];
      hitters[b.id] = {
        kind: 'hitter', id: b.id, team: b.team, pos: main, AB: b.AB, ops: b.OPS, BA: b.H / (b.AB || 1),
        HR: b.HR, RBI: b.RBI, eligible: b.AB >= all.minAB
      };
    });

    var arms = all.pitchers.map(function (p) {
      return {
        kind: 'pitcher', id: p.id, team: p.team, W: p.W, L: p.L, K: p.K, IP: p.IP,
        era: p.IP ? p.ER * 9 / p.IP : Infinity, eligible: p.IP > 0 && p.IP >= all.minIP
      };
    });
    var pool = arms.filter(function (p) { return p.eligible; });
    var winRank = ranks(pool, function (p) { return p.W; }, true);
    var eraRank = ranks(pool, function (p) { return Stats.round(p.era, 2); }, false);
    pool.forEach(function (p) { p.avgRank = (winRank[p.id] + eraRank[p.id]) / 2; });
    return { games: games, minAB: all.minAB, minIP: all.minIP, hitters: hitters, arms: arms, pool: pool };
  }

  function pickSquad(name, squadTeams, c) {
    var mine = Object.keys(c.hitters).map(function (id) { return c.hitters[id]; })
      .filter(function (h) { return squadTeams.indexOf(h.team) >= 0; });
    var notes = {}, lineup = [], eligibleAt = {}, complete = true;

    FIELD.forEach(function (pos) {
      var atPos = mine.filter(function (h) { return h.pos === pos; });
      var eligible = atPos.filter(function (h) { return h.eligible; }).sort(hitterOrder);
      eligibleAt[pos] = eligible;
      if (eligible.length) lineup.push(eligible[0]);
      else if (atPos.length) {
        var best = atPos.slice().sort(hitterOrder)[0];
        notes[best.id] = 'does not have enough at-bats (nobody does at the position)';
        lineup.push(best);
      } else { lineup.push({ kind: 'hitter', pos: pos, empty: true }); complete = false; }
    });

    var picked = {};
    lineup.forEach(function (h) { if (!h.empty) picked[h.id] = true; });
    // the designated hitter: the best of the others
    var rest = mine.filter(function (h) { return !picked[h.id]; });
    var dhPool = rest.filter(function (h) { return h.eligible; }).sort(hitterOrder);
    var dh = dhPool[0] || rest.slice().sort(hitterOrder)[0] || null;
    if (dh) { picked[dh.id] = true; if (!dh.eligible) notes[dh.id] = 'does not have enough at-bats'; }
    else complete = false;

    var staffPool = c.pool.filter(function (p) { return squadTeams.indexOf(p.team) >= 0; }).sort(pitcherOrder);
    var staff = staffPool.slice(0, 2);
    if (staff.length < 2) {                                // too few arms with the innings: best of the rest
      c.arms.filter(function (p) { return squadTeams.indexOf(p.team) >= 0 && !p.eligible && p.IP > 0; })
        .sort(function (a, b) { return (a.era - b.era) || byText(a.id, b.id); })
        .slice(0, 2 - staff.length).forEach(function (p) { notes[p.id] = 'does not have enough innings'; staff.push(p); });
    }
    if (staff.length < 2) complete = false;

    var added = [];
    var chosen = {};
    lineup.concat(dh ? [dh] : [], staff).forEach(function (e) { if (e.team) chosen[e.team] = true; });
    squadTeams.forEach(function (team) {
      if (chosen[team]) return;
      var options = [];    // [places short, relative gap, hitter 0 / pitcher 1, id, player, reason]
      FIELD.forEach(function (pos) {
        var ordered = eligibleAt[pos], winner = ordered[0];
        ordered.forEach(function (h, place) {
          if (h.team !== team || place < 1 || picked[h.id]) return;
          var gap = winner.ops ? (winner.ops - h.ops) / winner.ops : 0;
          options.push([place, gap, 0, h.id, h, place + (place > 1 ? ' places' : ' place') + ' behind the ' + name +
            ' all-star at ' + pos + ' (OPS ' + pct(h.ops) + ' vs ' + pct(winner.ops) + ')']);
        });
      });
      staffPool.forEach(function (p, place) {
        if (p.team !== team || place < 2) return;
        var gap = c.pool.length ? (p.avgRank - staff[1].avgRank) / c.pool.length : 0;
        options.push([place - 1, gap, 1, p.id, p, 'pitcher #' + (place + 1) + ' on the ' + name +
          ' staff by average rank (' + p.avgRank + ' vs ' + staff[1].avgRank + ' for the second pick)']);
      });
      var choice;
      if (options.length) {
        options.sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]) || byText(a[3], b[3]); });
        choice = { player: options[0][4], why: options[0][5] };
      } else {
        var fallback = mine.filter(function (h) { return h.team === team && !picked[h.id]; }).sort(hitterOrder)[0];
        if (!fallback) return;
        choice = { player: fallback, why: 'best hitter on the team (nobody has enough at-bats)' };
      }
      added.push({ player: choice.player, team: team, why: 'added so ' + team + ' is represented: ' + choice.why });
      chosen[team] = true;
    });

    return { name: name, teams: squadTeams.slice(), hitters: lineup, dh: dh, pitchers: staff, added: added,
             notes: notes, complete: complete };
  }

  /* The two squads from the finished games. */
  function select(finished, data) {
    var sides = split(data.teams);
    var c = candidates(finished, data);
    return {
      games: c.games.length, minAB: c.minAB, minIP: c.minIP,
      squads: [pickSquad('East', sides.East, c), pickSquad('West', sides.West, c)]
    };
  }

  /* All 20 rounds are in the book: the squads are final and the game can be played. */
  function ready(finished, data) {
    var need = data.games.filter(function (g) { return g.round <= AFTER_ROUND; }).length;
    return finished.filter(function (g) { return g.round <= AFTER_ROUND; }).length >= need;
  }

  /* ---------------------------------------------------- the batting order
     A port of build_batting_order in dice-baseball\replay\round_builder.py, nine men with a DH. */
  function r3(x) { return Stats.round(x, 3); }       // rounded as Python does

  function figures(card) {
    var s = card.stats, singles = s.H - s.x2B - s.x3B - s.HR;
    var ratio = function (a, b) { return b ? a / b : 0; };
    return {
      BA: r3(ratio(s.H, s.AB)),
      OBP: r3(ratio(s.H + s.BB + s.HBP, s.AB + s.BB + s.HBP + s.SF)),
      SLG: r3(ratio(singles + 2 * s.x2B + 3 * s.x3B + 4 * s.HR, s.AB)),
      speed: r3(ratio(s.SB, singles + s.BB))
    };
  }

  function speedTiers(players) {
    var ranked = players.slice().sort(function (a, b) { return b.speed - a.speed; });
    var gaps = [];
    for (var i = 0; i < ranked.length - 1; i++) gaps.push([ranked[i].speed - ranked[i + 1].speed, i]);
    var cuts = gaps.filter(function (g) { return g[0] > 0; })
      .sort(function (a, b) { return b[0] - a[0]; }).slice(0, 2)
      .map(function (g) { return g[1]; }).sort(function (a, b) { return a - b; });
    var clusters = [], start = 0;
    cuts.forEach(function (cut) { clusters.push(ranked.slice(start, cut + 1)); start = cut + 1; });
    clusters.push(ranked.slice(start));
    var labels = clusters.length === 1 ? ['Medium'] : clusters.length === 2 ? ['Fast', 'Slow'] : ['Fast', 'Medium', 'Slow'];
    var out = {};
    clusters.forEach(function (cluster, i) { cluster.forEach(function (p) { out[p.id] = labels[i]; }); });
    return out;
  }

  /* ids of the nine hitters -> the nine ids in batting order */
  function battingOrder(ids, data) {
    var stats = {};
    ids.forEach(function (id) { var f = figures(data.batting[id]); f.id = id; stats[id] = f; });
    var people = ids.map(function (id) { return stats[id]; });
    var tiers = speedTiers(people);
    var pool = ids.slice(), order = {};
    var take = function (id) { pool.splice(pool.indexOf(id), 1); };
    var sorted = function (list, key) {
      return list.slice().sort(function (a, b) { return key(b) - key(a); });   // ties keep their order
    };

    var bySlg = sorted(ids, function (id) { return stats[id].SLG; });
    var anchor = bySlg.shift();
    order[3] = anchor; take(anchor);
    var slot = 4;
    if (bySlg.length) {
      var second = bySlg.shift();
      if (tiers[second] !== 'Fast') { order[slot++] = second; take(second); }
    }
    for (var n = 0; n < 2 && bySlg.length; n++) {
      var next = bySlg.shift();
      if (tiers[next] === 'Slow') { order[slot++] = next; take(next); }
    }

    var fastest = function (list) {
      return list.reduce(function (best, id) {
        var a = stats[id], b = stats[best];
        return (a.speed > b.speed || (a.speed === b.speed && a.OBP > b.OBP)) ? id : best;
      });
    };
    var byObp = sorted(pool, function (id) { return stats[id].OBP; });
    var lead = fastest(byObp.slice(0, 3));
    order[1] = lead; take(lead); byObp.splice(byObp.indexOf(lead), 1);
    var two = fastest(byObp.slice(0, 3));
    order[2] = two; take(two);

    var rest = pool.slice().sort(function (a, b) { return (stats[b].BA - stats[a].BA) || (stats[b].OBP - stats[a].OBP); });
    for (var s = 1; s <= 9 && rest.length; s++) if (!order[s]) order[s] = rest.shift();
    var out = [];
    for (var k = 1; k <= 9; k++) out.push(order[k]);
    return out;
  }

  /* The game for engine and screens. home: 'East' or 'West'. */
  function describe(selection, home, data) {
    var byName = {};
    selection.squads.forEach(function (s) { byName[s.name] = s; });
    var visitor = home === 'East' ? 'West' : 'East';
    var teams = {};
    selection.squads.forEach(function (squad) {
      var position = {};
      squad.hitters.forEach(function (h) { position[h.id] = h.pos; });
      position[squad.dh.id] = 'DH';
      var ids = squad.hitters.map(function (h) { return h.id; }).concat(squad.dh.id);
      teams[squad.name] = {
        lineup: battingOrder(ids, data).map(function (id) { return [id, position[id]]; }),
        starter: squad.pitchers[0].id, relief: squad.pitchers[1].id
      };
    });
    return { num: 'AS', round: AFTER_ROUND, away: visitor, home: home, allStar: true, teams: teams };
  }

  var api = { AFTER_ROUND: AFTER_ROUND, FIELD: FIELD, CITY: CITY, split: split, select: select, ready: ready,
              battingOrder: battingOrder, describe: describe, figures: figures };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AllStar = api;
})(this);
