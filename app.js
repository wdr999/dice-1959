/* The screens. All game logic is in game.js; this file draws it and saves it. */
(function () {
  'use strict';

  var DATA = window.DICE_DATA;
  DATA.names.East = 'East All-Stars';
  DATA.names.West = 'West All-Stars';
  var KEY = 'dice-1959';
  var UNDO = KEY + '-before-reset';
  var app = document.getElementById('app');
  var sheet = document.getElementById('sheet');
  var view = { name: 'home', tab: 'games', num: null, team: null, round: null };
  var rolling = false;
  var saved = load();

  /* ------------------------------------------------------------ saving */
  // done: finished games played here; live: games under way, as a list of actions
  function blank() { return { done: {}, live: {} }; }

  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.done && s.live) return s;
    } catch (e) { /* start fresh */ }
    return blank();
  }

  function store() {
    try { localStorage.setItem(KEY, JSON.stringify(saved)); }
    catch (e) { alert('Could not save the game on this device. Use Backup to keep a copy.'); }
  }

  /* ------------------------------------------------------------ dice */
  function die() {
    var box = new Uint8Array(1);
    do { crypto.getRandomValues(box); } while (box[0] >= 252);
    return box[0] % 6 + 1;
  }

  var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  function dieHtml(value, color) {
    var cells = '';
    for (var i = 0; i < 9; i++) {
      cells += '<i' + (value && PIPS[value].indexOf(i) >= 0 ? ' class="on"' : '') + '></i>';
    }
    return '<span class="die ' + color + '" aria-label="' + color + ' ' + (value || '') + '">' + cells + '</span>';
  }

  /* ------------------------------------------------------------ helpers */
  function esc(text) {
    return String(text).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function meta(num) { return num === 'AS' ? allStarGame() : DATA.games.filter(function (g) { return g.num === num; })[0]; }
  // the workbook's result wins over one played here
  function fromBook(g) { return g.result || null; }
  function rowsOf(g) { return fromBook(g) || (saved.done[g.num] && saved.done[g.num].rows) || null; }

  function finished() {
    return DATA.games.filter(rowsOf).map(function (g) {
      return { num: g.num, round: g.round, away: g.away, home: g.home, rows: rowsOf(g) };
    });
  }

  /* The All-Star game is an exhibition: it is kept under the key AS, apart from the season's games,
     and finished() never lists it, so no standing or statistic ever counts it. */
  function asReady() { return AllStar.ready(finished(), DATA); }
  function asSelection() { return AllStar.select(finished(), DATA); }

  function allStarGame() {
    var picks = asSelection();
    if (!picks.squads.every(function (s) { return s.complete; })) return null;
    if (!saved.asHome) { saved.asHome = die() <= 3 ? 'East' : 'West'; store(); }    // drawn once
    return AllStar.describe(picks, saved.asHome, DATA);
  }

  // the All-Star game is next once round 20 is done, before any later round is started
  function asDue() {
    return !saved.done.AS && asReady() && !DATA.games.some(function (g) {
      return g.round > AllStar.AFTER_ROUND && (rowsOf(g) || saved.live[g.num]);
    });
  }

  function dotted(number) {
    return number.length === 3 ? number.slice(0, 2) + '.' + number.slice(2) : number;
  }

  function span(lo, hi) { return lo === hi ? dotted(lo) : dotted(lo) + '-' + dotted(hi); }
  function twoDice(range) { return range[0] === range[1] ? range[0] : range.join('-'); }

  /* ------------------------------------------------------------ home */
  function home() {
    var next = DATA.games.filter(function (g) { return !rowsOf(g); })[0];
    var played = DATA.games.filter(rowsOf).length;
    var live = Object.keys(saved.live).filter(function (k) { return k !== 'AS'; })
      .map(Number).sort(function (a, b) { return a - b; })[0];
    var html = '<header><h1>' + DATA.season + ' Dice Replay</h1>' +
      '<p class="sub">Bill\'s No Chart Baseball &middot; ' + played + ' of ' + DATA.games.length + ' games played</p></header>';
    if (saved.live.AS || (!live && asDue())) {
      html += '<button class="big" data-open="AS">' + (saved.live.AS ? 'Resume' : 'Next') + ': All-Star Game' +
        '<small>East All-Stars vs West All-Stars</small></button>';
    } else if (live || next) {
      var target = live || next.num, g = meta(target);
      html += '<button class="big" data-open="' + target + '">' + (live ? 'Resume' : 'Next') + ': Game ' + target +
        '<small>' + esc(DATA.names[g.away]) + ' at ' + esc(DATA.names[g.home]) + '</small></button>';
    }
    html += '<nav>' + tab('games', 'Schedule') + tab('standings', 'Standings') + tab('leaders', 'Leaders') +
      tab('stars', 'All-Stars') + tab('highs', 'Game Highs') + tab('teams', 'Team Stats') + tab('league', 'League Stats') +
      tab('save', 'Save') + '</nav>';
    if (view.tab === 'games') html += schedule();
    else if (view.tab === 'standings') html += standings();
    else if (view.tab === 'leaders') html += leadersPage();
    else if (view.tab === 'stars') html += starsPage();
    else if (view.tab === 'highs') html += highsPage();
    else if (view.tab === 'teams') html += teamsPage();
    else if (view.tab === 'league') html += leaguePage();
    else html += savePage();
    return html;
  }

  function tab(id, label) {
    return '<button class="tab' + (view.tab === id ? ' active' : '') + '" data-tab="' + id + '">' + label + '</button>';
  }

  // the round being played: the first one with a game still to play
  function currentRound() {
    var next = DATA.games.filter(function (g) { return !rowsOf(g); })[0];
    return next ? next.round : DATA.rounds;
  }

  function roundPicker(round) {
    var options = '';
    for (var i = 1; i <= DATA.rounds; i++) {
      options += '<option value="' + i + '"' + (i === round ? ' selected' : '') + '>Round ' + i + ' of ' + DATA.rounds + '</option>';
    }
    return '<div class="rounds"><button data-round="' + (round - 1) + '"' + (round > 1 ? '' : ' disabled') +
      ' aria-label="previous round">&lsaquo;</button><select id="round" aria-label="round">' + options + '</select>' +
      '<button data-round="' + (round + 1) + '"' + (round < DATA.rounds ? '' : ' disabled') +
      ' aria-label="next round">&rsaquo;</button></div>';
  }

  function schedule() {
    var round = view.round || currentRound(), html = roundPicker(round);
    DATA.games.filter(function (g) { return g.round === round; }).forEach(function (g) {
      var rows = rowsOf(g), state = '';
      var away = g.away, homeTeam = g.home;
      if (rows) {
        var s = Stats.summary(rows, g.away, g.home);
        away = (s[g.away].dec === 'w' ? '<b>' : '') + g.away + ' ' + s[g.away].R + (s[g.away].dec === 'w' ? '</b>' : '');
        homeTeam = (s[g.home].dec === 'w' ? '<b>' : '') + g.home + ' ' + s[g.home].R + (s[g.home].dec === 'w' ? '</b>' : '');
        state = 'Final';
      } else if (saved.live[g.num]) {
        state = 'In progress';
      }
      html += '<button class="game" data-open="' + g.num + '"><span class="no">' + g.num + '</span>' +
        '<span class="match">' + away + ' <em>at</em> ' + homeTeam + '</span><span class="state">' + state + '</span></button>';
    });
    return html + (round === AllStar.AFTER_ROUND ? starRow() : '');
  }

  function starRow() {
    var done = saved.done.AS, ready = asReady(), match = 'East <em>vs</em> West', state = 'After round 20';
    if (done) {
      var g = allStarGame(), s = Stats.summary(done.rows, g.away, g.home);
      var line = function (t) { return (s[t].dec === 'w' ? '<b>' : '') + t + ' ' + s[t].R + (s[t].dec === 'w' ? '</b>' : ''); };
      match = line(g.away) + ' <em>at</em> ' + line(g.home);
      state = 'Final';
    } else if (saved.live.AS) state = 'In progress';
    else if (ready) state = 'Ready';
    return '<h3>All-Star Game</h3><button class="game"' + (ready ? ' data-open="AS"' : ' disabled') +
      '><span class="no">AS</span><span class="match">' + match + '</span><span class="state">' + state + '</span></button>';
  }

  function standings() {
    var rows = Stats.standings(DATA.teams, finished(), DATA.games).map(function (t) {
      var magic = t.magic === undefined ? (t.out ? '-' : '') : t.magic > 0 ? t.magic : 'In';
      return '<tr><td class="l">' + esc(DATA.names[t.team]) + '</td><td>' + t.W + '</td><td>' + t.L +
        '</td><td>' + Stats.avg(t.W, t.W + t.L) + '</td><td>' + (t.GB ? t.GB.toFixed(1) : '-') +
        '</td><td>' + t.RS + '</td><td>' + t.RA + '</td><td class="value">' + magic + '</td></tr>';
    }).join('');
    return '<table class="box"><tr><th class="l">Team</th><th>W</th><th>L</th><th>Pct</th><th>GB</th><th>RS</th><th>RA</th>' +
      '<th>Magic</th></tr>' + rows + '</table>' +
      '<p class="note">Ties go to the most runs scored per game, then the fewest allowed. ' +
      'Magic is the first-place team&rsquo;s magic number; In means it has clinched, ' +
      'and - marks a team that is eliminated.</p>';
  }

  function playerName(id) { return (DATA.batting[id] || DATA.pitching[id]).name; }

  function leadersPage() {
    var all = Stats.leaders(finished(), DATA.teams.length);
    function table(title, list, show, kind) {
      var rows = list.map(function (x) {
        var card = (kind || 'bat') + ':' + x.id;
        return '<tr data-card="' + card + '"><td class="l">' + esc(playerName(x.id)) + '</td><td>' + x.team +
          '</td><td class="value">' + show(x) + '</td></tr>';
      }).join('');
      return '<h3>' + title + '</h3><table class="box">' + (rows || '<tr><td class="l">None yet</td></tr>') + '</table>';
    }
    var plain = function (x) { return x.value; };
    var rate = function (x) { return Stats.avg(x.value, 1); };
    return '<h2>Batting</h2>' +
      table('Batting average', all.BA, rate) +
      table('OPS', all.OPS, rate) +
      table('Home runs', all.HR, plain) +
      table('Runs batted in', all.RBI, plain) +
      table('Runs produced', all.RP, plain) +
      table('Stolen bases', all.SB, plain) +
      table('Hitting streak', all.STREAK, function (x) { return x.value + ' G' + (x.active ? ' (active)' : ''); }) +
      '<h2>Pitching</h2>' +
      table('Earned run average', all.ERA, function (x) { return x.value.toFixed(2); }, 'pit') +
      table('Wins', all.W, function (x) { return x.value + '-' + x.losses; }, 'pit') +
      table('Strikeouts', all.K, plain, 'pit') +
      table('Shutouts', all.SHO, plain, 'pit') +
      '<p class="note">Batting average and OPS need ' + Math.ceil(all.minAB - 1e-9) + ' at-bats; ERA needs ' +
      Math.ceil(all.minIP - 1e-9) + ' innings. Tap a player to see the card.</p>';
  }

  /* ------------------------------------------------------------ the All-Stars tab */
  function starsPage() {
    var picks = asSelection(), ready = asReady(), done = saved.done.AS;
    var total = DATA.games.filter(function (g) { return g.round <= AllStar.AFTER_ROUND; }).length;
    var html = '<p class="note">' + (ready
      ? 'The squads are final, picked from rounds 1-' + AllStar.AFTER_ROUND + '.'
      : 'Probable all-stars: the leaders after ' + picks.games + ' of the ' + total + ' games in rounds 1-' +
        AllStar.AFTER_ROUND + '. The picks can change until round ' + AllStar.AFTER_ROUND + ' is finished.') + '</p>';
    if (done) {
      var g = allStarGame(), s = Stats.summary(done.rows, g.away, g.home);
      html += '<button class="big" data-open="AS">All-Star Game: ' + g.away + ' ' + s[g.away].R + ', ' + g.home + ' ' + s[g.home].R +
        '<small>Final &middot; see the box score</small></button>';
    } else if (ready) {
      html += '<button class="big" data-open="AS">' + (saved.live.AS ? 'Resume' : 'Play') + ' the All-Star Game<small>' +
        'East All-Stars vs West All-Stars</small></button>';
    } else {
      html += '<p class="note">The game opens when round ' + AllStar.AFTER_ROUND + ' is finished (' + (total - picks.games) + ' games to go).</p>';
    }

    var notes = [];
    picks.squads.forEach(function (squad) {
      var ba = function (h) { return Stats.avg(Math.round(h.BA * 1000), 1000); };
      var hitRow = function (h, pos, bench) {
        if (h.empty) return '<tr><td class="l">' + pos + '</td><td class="l">none yet</td><td></td><td></td><td></td><td></td></tr>';
        var star = squad.notes[h.id] || bench ? '*' : '';
        if (squad.notes[h.id]) notes.push('* ' + esc(playerName(h.id)) + ' (' + h.team + ', ' + squad.name + '): ' + squad.notes[h.id] + '.');
        return '<tr data-card="bat:' + h.id + '"><td class="l">' + pos + '</td><td class="l">' + esc(playerName(h.id)) + star +
          '</td><td>' + h.team + '</td><td>' + ba(h) + '</td><td>' + h.HR + '</td><td>' + h.RBI + '</td></tr>';
      };
      var armRow = function (p, role, bench) {
        var star = squad.notes[p.id] || bench ? '*' : '';
        if (squad.notes[p.id]) notes.push('* ' + esc(playerName(p.id)) + ' (' + p.team + ', ' + squad.name + '): ' + squad.notes[p.id] + '.');
        return '<tr data-card="pit:' + p.id + '"><td class="l">' + role + '</td><td class="l">' + esc(playerName(p.id)) + star + '</td><td>' +
          p.team + '</td><td>' + p.W + '-' + p.L + '</td><td>' + (isFinite(p.era) ? Stats.round(p.era, 2).toFixed(2) : '-') +
          '</td><td>' + p.K + '</td></tr>';
      };
      html += '<h2>' + squad.name + ' <small>' + squad.teams.join(' &middot; ') + '</small></h2>' +
        '<table class="box"><tr><th class="l">Pos</th><th class="l">Player</th><th>Tm</th><th>BA</th><th>HR</th><th>RBI</th></tr>' +
        squad.hitters.map(function (h) { return hitRow(h, h.pos); }).join('') +
        (squad.dh ? hitRow(squad.dh, 'DH') : '') + '</table>' +
        '<table class="box"><tr><th class="l">Inn</th><th class="l">Pitcher</th><th>Tm</th><th>W-L</th><th>ERA</th><th>SO</th></tr>' +
        squad.pitchers.map(function (p, i) { return armRow(p, i ? '6+' : '1-5'); }).join('') + '</table>';
      if (squad.added.length) {
        html += '<table class="box"><tr><th class="l" colspan="6">Bench</th></tr>' + squad.added.map(function (x) {
          notes.push('* ' + esc(playerName(x.player.id)) + ' (' + x.team + ', ' + squad.name + '): ' + esc(x.why) + '.');
          return x.player.kind === 'pitcher' ? armRow(x.player, 'P', true) : hitRow(x.player, x.player.pos, true);
        }).join('') + '</table>';
      }
    });
    return html + (notes.length ? '<p class="note">' + notes.join('<br>') + '</p>' : '') +
      '<p class="note">The sides are the three eastern and three western teams by city longitude: East ' +
      picks.squads[0].teams.join(', ') + '; West ' + picks.squads[1].teams.join(', ') + '. Each side has the best OPS at every position ' +
      '(a man\'s position is where he has started most), a designated hitter (the best OPS among the rest), and the two pitchers ' +
      'with the best average of their wins rank and ERA rank. Hitters need ' + Math.ceil(picks.minAB - 1e-9) + ' at-bats and pitchers ' +
      Math.ceil(picks.minIP - 1e-9) + ' innings. Every team has at least one all-star. The better pitcher works innings 1-5 ' +
      'and the other from the 6th on. It is an exhibition: nothing in it counts in the standings or the statistics. ' +
      'Tap a player to see the card.</p>';
  }

  function highsPage() {
    var all = Stats.gameHighs(finished());
    function table(title, list) {
      var rows = list.map(function (x) {
        var who = x.id ? esc(playerName(x.id)) + ' <small>' + x.team + '</small>' : esc(DATA.names[x.team]);
        return '<tr data-open="' + x.num + '"><td class="l">' + who + '</td><td class="value">' + x.value +
          '</td><td><small>vs ' + x.opp + ', game ' + x.num + '</small></td></tr>';
      }).join('');
      return '<h3>' + title + '</h3><table class="box highs">' + (rows || '<tr><td class="l">None yet</td></tr>') + '</table>';
    }
    return '<h2>Batting</h2>' +
      table('Runs scored', all.R) +
      table('Hits', all.H) +
      table('Home runs', all.HR) +
      table('Grand slams (most recent)', all.slams) +
      table('Runs batted in', all.RBI) +
      table('Runs produced', all.RP) +
      table('Cycles (most recent)', all.cycles) +
      table('Strikeouts', all.batterSO) +
      '<h2>Team</h2>' +
      table('Runs', all.teamR) +
      table('Hits', all.teamH) +
      '<h2>Pitching</h2>' +
      table('Strikeouts', all.pitcherSO) +
      table('Home runs allowed', all.pitcherHR) +
      table('Walks allowed', all.pitcherBB) +
      table('One-hitters and no-hitters (hits)', all.fewHits) +
      '<p class="note">Extra-inning games count only for grand slams and cycles. Tap a line to see that box score.</p>';
  }

  function teamsPage() {
    var names = {};
    Object.keys(DATA.batting).forEach(function (id) { names[id] = DATA.batting[id].name; });
    Object.keys(DATA.pitching).forEach(function (id) { names[id] = DATA.pitching[id].name; });
    var stats = Stats.teamStats(finished(), DATA.teams, names);
    var html = '<div class="chips">' + [null].concat(DATA.teams.slice().sort()).map(function (t) {
      return '<button data-team="' + (t || '') + '"' + (view.team === t ? ' class="active"' : '') + '>' + (t || 'All teams') + '</button>';
    }).join('') + '</div>';

    function table(first, headers, rows) {
      return '<div class="scroll"><table class="wide"><tr><th class="l">' + first + '</th>' +
        headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr>' + rows.map(function (r) {
          return '<tr' + (r.attr || '') + '><td class="l">' + r.name + '</td>' +
            r.cells.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
        }).join('') + '</table></div>';
    }

    if (!view.team) {
      var line = function (key) {
        return stats.teams.map(function (t) { return { name: t.team, attr: ' data-team="' + t.team + '"', cells: t[key] }; });
      };
      return html + '<h3>Team batting</h3>' + table('Team', stats.hitHeaders, line('hitTotal')) +
        '<h3>Team pitching</h3>' + table('Team', stats.pitchHeaders, line('pitchTotal')) +
        '<p class="note">Teams are in standings order. Slide a table sideways for more. Tap a team to see its players.</p>';
    }

    var t = stats.teams.filter(function (x) { return x.team === view.team; })[0];
    var place = stats.teams.indexOf(t) + 1;
    html += '<h2>' + esc(DATA.names[t.team]) + ' <small>' + t.W + '-' + t.L + ' &middot; place ' + place + '</small></h2>';
    if (!t.hitting.length) return html + '<p class="note">No games played yet.</p>';
    function players(list, kind, total) {
      return list.map(function (p) {
        return { name: esc(names[p.id]), attr: ' data-card="' + kind + ':' + p.id + '"', cells: p.cells };
      }).concat({ name: 'Team', attr: ' class="total"', cells: total });
    }
    return html + '<h3>Hitting</h3>' + table('Player', stats.hitHeaders, players(t.hitting, 'bat', t.hitTotal)) +
      '<h3>Pitching</h3>' + table('Player', stats.pitchHeaders, players(t.pitching, 'pit', t.pitchTotal)) +
      '<p class="note">Slide a table sideways for more. Tap a player to see the card.</p>';
  }

  function leaguePage() {
    var all = Stats.league(finished());
    if (!all.games) return '<p class="note">No games played yet.</p>';
    function rates(list) {
      return '<div class="rates">' + list.map(function (r) { return '<div><small>' + r[0] + '</small><b>' + r[1] + '</b></div>'; }).join('') + '</div>';
    }
    function counts(list) {
      return '<table class="box totals"><tr><th class="l"></th><th>Total</th><th>Per game</th></tr>' + list.map(function (r) {
        return '<tr><td class="l">' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td></tr>';
      }).join('') + '</table>';
    }
    return '<p class="note">All six teams together, ' + all.games + (all.games === 1 ? ' game' : ' games') +
      '. &ldquo;Per game&rdquo; means for one team in one game.</p>' +
      '<h3>Batting</h3>' + rates(all.batting.rates) + counts(all.batting.counts) +
      '<h3>Pitching and fielding</h3>' + rates(all.pitching.rates) + counts(all.pitching.counts) +
      '<h3>Games</h3><table class="box totals">' + all.results.map(function (r) {
        return '<tr><td class="l">' + r[0] + '</td><td>' + r[1] + '</td></tr>';
      }).join('') + '</table>';
  }

  function savePage() {
    var n = Object.keys(saved.done).filter(function (k) { return k !== 'AS'; }).length;
    var book = DATA.games.filter(function (g) { return g.result; }).length;
    return '<p>' + n + ' finished game' + (n === 1 ? '' : 's') + ' played in this app, and ' + book +
      ' from your workbook. Games played here are kept on this device only.</p>' +
      '<button class="plain" data-do="backup">Save a backup file</button>' +
      '<button class="plain" data-do="restore">Restore from a backup file</button>' +
      '<input type="file" id="file" accept=".json,application/json" hidden>' +
      '<p class="note">The backup file is also what <code>import_results.py</code> reads to put your results into <code>league_' +
      DATA.season + '.xlsx</code>.</p>' +
      '<h3>Start over</h3>' +
      '<button class="plain danger" data-do="reset">Clear the games played here</button>' +
      (localStorage.getItem(UNDO) ? '<button class="plain" data-do="unreset">Undo the last clear</button>' : '') +
      '<p class="note">This clears only the games played in the app. The ' + book +
      ' games from your workbook stay.</p>' +
      '<p class="note">The All-Star game is kept in the backup too, but it is only an exhibition and never goes into the workbook.</p>' +
      '<p class="note credit">Player statistics: Lahman Baseball Database (CC BY-SA 3.0). The information used here was ' +
      'obtained free of charge from and is copyrighted by Retrosheet (www.retrosheet.org).</p>';
  }

  /* ------------------------------------------------------------ starting over */
  function reset() {
    if (!confirm('Clear the games played here?\n\nEvery result played in this app is cleared. ' +
      'The games from your workbook stay.')) return;
    try { localStorage.setItem(UNDO, JSON.stringify(saved)); }
    catch (e) { alert('Could not keep a copy for Undo, so nothing was cleared.'); return; }
    saved = blank();
    store();
    view.tab = 'games';
    view.round = null;
    goHome();
  }

  function unreset() {
    if (!confirm('Undo the last clear?\n\nThe results from before it come back. Anything played since is thrown away.')) return;
    try {
      var before = JSON.parse(localStorage.getItem(UNDO));
      saved = { done: before.done, live: before.live, asHome: before.asHome };
    } catch (e) { alert('There is nothing to undo.'); return; }
    localStorage.removeItem(UNDO);
    store();
    view.tab = 'games';
    view.round = null;
    goHome();
  }

  /* ------------------------------------------------------------ pre-game and box score */
  function preview(g) {
    var t = Stats.totals(finished());
    var html = topBar(g.allStar ? 'All-Star Game' : 'Game ' + g.num + ' &middot; Round ' + g.round);
    var squads = g.allStar ? asSelection().squads : [];
    [g.away, g.home].forEach(function (team, i) {
      var side = g.teams[team];
      html += '<h2>' + esc(DATA.names[team]) + ' <small>' + (i ? 'home' : 'visitors') + '</small></h2><table class="box">';
      side.lineup.forEach(function (entry, n) {
        var c = DATA.batting[entry[0]], s = t.batting[entry[0]] || { H: 0, AB: 0, HR: 0, RBI: 0 };
        var figures = entry[1] === 'P' ? '<td></td><td></td>'
          : '<td>' + Stats.avg(s.H, s.AB) + '</td><td>' + (s.HR || 0) + ' HR</td>';
        html += '<tr data-card="bat:' + entry[0] + '"><td>' + (n + 1) + '</td><td class="l">' + esc(c.name) + fastMark(c) +
          '</td><td>' + entry[1] + '</td>' + (g.allStar ? '<td>' + c.team + '</td>' : '') + figures + '</tr>';
      });
      var pitchRow = function (label, id, first) {
        var p = DATA.pitching[id], pt = t.pitching[id];
        return '<tr' + (first ? ' class="starter"' : '') + ' data-card="pit:' + id + '"><td>' + label + '</td><td class="l">' + esc(p.name) +
          '</td><td>' + p.throws + 'HP</td>' + (g.allStar ? '<td>' + p.team + '</td>' : '') + '<td>' + (pt ? pt.W + '-' + pt.L : '0-0') +
          '</td><td>' + (pt ? Stats.era(pt.ER, pt.IP) : '-') + '</td></tr>';
      };
      html += pitchRow(g.allStar ? '1-5' : 'SP', side.starter, true) + (side.relief ? pitchRow('6+', side.relief) : '') + '</table>';
      var bench = squads.filter(function (s) { return s.name === team; })[0];
      if (bench && bench.added.length) {
        html += '<p class="note">Also on the roster: ' + bench.added.map(function (x) { return esc(playerName(x.player.id)) + ' (' + x.team + ')'; }).join(', ') + '</p>';
      }
    });
    return html + '<p class="note">' + (g.allStar
      ? esc(DATA.names[g.home]) + ' are the home side, drawn at random. The better pitcher works innings 1-5 and the other the 6th on. ' +
        'The pitchers do not bat: each side has a designated hitter. An exhibition, so nothing here counts in the standings or the statistics. '
      : '') + 'Figures are this replay to date. Tap a player to see the card.</p>' +
      '<div class="bar"><button class="swing" data-do="play">Play ball</button></div>';
  }

  function fastMark(card) { return card.speed === 'F' ? ' <span class="fast">F</span>' : ''; }

  function boxScore(g, rows, line, noLine) {
    var sum = Stats.summary(rows, g.away, g.home);
    var html = noLine ? '' : lineScore(g, line, sum);
    [g.away, g.home].forEach(function (team) {
      var other = team === g.away ? g.home : g.away;
      html += '<h2>' + esc(DATA.names[team]) + '</h2><table class="box"><tr><th class="l">Batter</th><th>AB</th><th>R</th><th>H</th><th>RBI</th><th>BB</th><th>SO</th></tr>';
      var total = { AB: 0, R: 0, H: 0, RBI: 0, BB: 0, SO: 0 };
      var extras = { '2B': [], '3B': [], HR: [], SB: [], HBP: [] };
      rows.filter(function (r) { return r.team === team && r.pos !== 'SP'; }).forEach(function (r) {
        var s = Stats.parseLog(r.log), c = DATA.batting[r.id];
        html += '<tr><td class="l">' + esc(c.name) + ' <small>' + r.pos + '</small></td>';
        Object.keys(total).forEach(function (k) { total[k] += s[k]; html += '<td>' + s[k] + '</td>'; });
        html += '</tr>';
        Object.keys(extras).forEach(function (k) {
          if (s[k]) extras[k].push(c.last + (s[k] > 1 ? ' ' + s[k] : ''));
        });
      });
      html += '<tr class="total"><td class="l">Totals</td>' +
        Object.keys(total).map(function (k) { return '<td>' + total[k] + '</td>'; }).join('') + '</tr></table>';
      var notes = Object.keys(extras).filter(function (k) { return extras[k].length; })
        .map(function (k) { return '<b>' + k + '</b> ' + extras[k].map(esc).join(', '); });
      if (notes.length) html += '<p class="note">' + notes.join(' &middot; ') + '</p>';

      var arms = rows.filter(function (r) { return r.team === team && r.pos === 'SP'; });
      var against = { H: 0, BB: 0, SO: 0, R: 0 };
      rows.filter(function (r) { return r.team === other && r.pos !== 'SP'; }).forEach(function (r) {
        var s = Stats.parseLog(r.log);
        Object.keys(against).forEach(function (k) { against[k] += s[k]; });
      });
      html += '<table class="box"><tr><th class="l">Pitcher</th><th>IP</th><th>H</th><th>R</th><th>ER</th><th>BB</th><th>SO</th></tr>' +
        arms.map(function (sp) {
          // two men pitch in the All-Star game, so each row carries its own line
          var x = sp.h === undefined ? against : { H: sp.h, R: sp.r, BB: sp.bb, SO: sp.so };
          return '<tr><td class="l">' + esc(DATA.pitching[sp.id].name) + ' <small>' + String(sp.dec).toUpperCase() + '</small></td><td>' +
            Stats.innings(sp.ip) + '</td><td>' + x.H + '</td><td>' + x.R + '</td><td>' + sp.er + '</td><td>' +
            x.BB + '</td><td>' + x.SO + '</td></tr>';
        }).join('') + '</table>';
    });
    return html;
  }

  // line: {away: [runs by inning], home: [...]}; games typed on paper have none
  function lineScore(g, line, sum, current) {
    var innings = line ? Math.max(9, line.away.length) : 0;
    var head = '<tr><th class="l"></th>';
    for (var i = 1; i <= innings; i++) head += '<th' + (current && current.inning === i ? ' class="now"' : '') + '>' + i + '</th>';
    head += '<th>R</th><th>H</th><th>E</th></tr>';
    var body = [['away', g.away], ['home', g.home]].map(function (pair) {
      var row = '<tr><td class="l">' + pair[1] + '</td>';
      for (var i = 0; i < innings; i++) {
        var v = line[pair[0]][i];
        row += '<td>' + (v === undefined ? (current ? '' : 'x') : v) + '</td>';
      }
      var s = sum[pair[1]];
      return row + '<td class="rhe">' + s.R + '</td><td>' + s.H + '</td><td>' + s.E + '</td></tr>';
    }).join('');
    return '<table class="line">' + head + body + '</table>';
  }

  function topBar(title, menu) {
    return '<div class="top"><button data-do="home">&lsaquo; Games</button><span>' + title + '</span>' +
      (menu || '<span class="pad"></span>') + '</div>';
  }

  /* ------------------------------------------------------------ the game */
  var current = null;                      // the game.js object on screen

  function open(num) {
    view.name = 'game';
    view.num = num;
    current = null;
    var g = meta(num);
    if (!g) { view.name = 'home'; return render(); }
    view.round = g.round;
    if (!rowsOf(g) && saved.live[num]) {
      try { current = Game.replay(DATA, g, saved.live[num]); }
      catch (e) {
        alert('This saved game could not be read, so it starts over.');
        delete saved.live[num];
        store();
      }
    }
    render();
    window.scrollTo(0, 0);
  }

  function gameScreen() {
    var g = meta(view.num);
    var title = g.allStar ? 'All-Star Game' : 'Game ' + g.num + ' &middot; Round ' + g.round;
    if (current) return playScreen(g, title);
    var done = saved.done[g.num];
    var rows = rowsOf(g);
    if (!rows) return preview(g);
    var book = fromBook(g);
    var html = topBar(title, !book ? '<button data-do="replay">Replay</button>' : null);
    html += boxScore(g, rows, !book && done ? done.line : null);
    if (book) html += '<p class="note">This game came from your workbook.</p>';
    else if (done.plays) html += '<h3>Play by play</h3>' + playList(done.plays);
    return html;
  }

  function playList(plays) {
    return '<ol class="plays">' + plays.slice().reverse().map(function (p) {
      return '<li class="' + p.kind + '">' + esc(p.text) + '</li>';
    }).join('') + '</ol>';
  }

  function sums(game) {
    var sum = {};
    game.sides.forEach(function (s) { sum[s.team] = { R: s.runs, H: s.hits, E: s.errors }; });
    return sum;
  }

  function lines(game) { return { away: game.sides[0].line.slice(), home: game.sides[1].line.slice() }; }

  function playScreen(g, title) {
    var G = current;
    var html = topBar(title, '<button data-do="restart">Restart</button>');
    html += lineScore(g, lines(G), sums(G), G.over ? null : { inning: G.inning });
    if (!G.over) {
      var batter = G.batter(), pitcher = G.fld().pitcher;
      var t = Stats.totals(finished());
      var bs = t.batting[batter.id] || { H: 0, AB: 0, HR: 0, RBI: 0 };
      var ps = t.pitching[pitcher.id];
      var today = Stats.parseLog(batter.log);
      // the pitcher's record and ERA with today's earned runs and outs counted in
      var ip = (ps ? ps.IP : 0) + pitcher.s.outs / 3;
      var er = (ps ? ps.ER : 0) + pitcher.s.ER + G.earned().length;
      var line = (ps ? ps.W + '-' + ps.L : '0-0') + (ip ? ', ' + Stats.era(er, ip) + ' ERA' : '');
      // one colour for the visitors and one for the home team, so the boxes swap each half inning
      var batSide = G.half ? 'home' : 'away', pitSide = G.half ? 'away' : 'home';
      // in the All-Star game each man's own team, not East or West
      var batTeam = g.allStar ? batter.card.team : G.bat().team, pitTeam = g.allStar ? pitcher.card.team : G.fld().team;
      html += '<div class="situation">' + diamond(G) +
        '<div class="count"><div class="inning">' + (G.half ? '&#9660;' : '&#9650;') + ' ' + G.inning + '</div>' +
        '<div class="outs">' + [0, 1].map(function (i) { return '<i' + (G.outs > i ? ' class="on"' : '') + '></i>'; }).join('') +
        '<span>' + G.outs + ' out</span></div><button class="boxbtn" data-do="box">Box Score</button></div></div>';
      html += '<div class="matchup">' +
        '<button class="' + batSide + '" data-card="bat:' + batter.id + '"><small>At bat &middot; ' + batter.pos + ' &middot; ' + batTeam + '</small>' +
        '<b>' + esc(batter.card.name) + fastMark(batter.card) + '</b><span>' + today.H + ' for ' + today.AB + ' today' +
        (batter.pos === 'P' ? '' : ' &middot; ' + Stats.avg((bs.H || 0) + today.H, (bs.AB || 0) + today.AB) + ', ' +
          ((bs.HR || 0) + today.HR) + ' HR') + '</span></button>' +
        '<button class="' + pitSide + '" data-card="pit:' + pitcher.id + '"><small>Pitching &middot; ' + pitTeam + '</small><b>' + esc(pitcher.card.name) +
        '</b><span>' + line + ' &middot; ' + pitcher.s.SO + ' SO today</span></button></div>';
      // the bar keeps its height when there is nothing to say, so the buttons never move
      var notes = Stats.hitterNotes(finished().filter(function (x) {
        return g.allStar ? x.round <= AllStar.AFTER_ROUND : x.num < g.num;
      }),
        batter.id, batter.log, DATA.teams.length, batter.pos === 'P').slice(0, 2);
      html += '<div class="buzz ' + batSide + (notes.length ? '' : ' quiet') + '">' +
        notes.map(function (n) { return '<p>' + esc(n) + '</p>'; }).join('') + '</div>';
    }
    html += '<div id="roll">' + rollHtml(G.last) + '</div>';
    html += '<div class="bar">' + buttons(G) + '</div>';
    if (G.over) html += boxScore(g, Game.resultRows(G), null, true);
    html += '<h3>Play by play</h3>' + playList(G.plays);
    return html;
  }

  function diamond(G) {
    var spots = [[78, 50], [50, 22], [22, 50]];
    var svg = '<svg viewBox="0 0 100 84" class="diamond" role="img" aria-label="bases">' +
      '<path d="M50 78 L78 50 L50 22 L22 50 Z" class="path"/>';
    spots.forEach(function (s, i) {
      svg += '<rect x="' + (s[0] - 9) + '" y="' + (s[1] - 9) + '" width="18" height="18" transform="rotate(45 ' + s[0] + ' ' + s[1] +
        ')" class="base' + (G.bases[i] ? ' on' : '') + '"/>';
    });
    svg += '</svg>';
    var names = G.bases.map(function (r, i) {
      return r ? '<li><b>' + ['1st', '2nd', '3rd'][i] + '</b> ' + esc(r.batter.card.last) + fastMark(r.batter.card) + '</li>' : '';
    }).join('');
    return svg + '<ul class="runners">' + (names || '<li>Bases empty</li>') + '</ul>';
  }

  function rollHtml(last) {
    if (!last) return '<div class="dice">' + dieHtml(0, 'red') + dieHtml(0, 'white') + dieHtml(0, 'green') +
      '</div><p class="result">Play ball!</p>';
    var colors = ['red', 'white', 'green'];
    var dice = last.dice.map(function (v, i) { return dieHtml(v, colors[i]); }).join('');
    if (last.extra) dice += '<span class="plus">+</span>' + dieHtml(last.extra.die, 'white');
    var where = '';
    if (last.line) {
      where = (last.onBatter ? 'Batter' : 'Pitcher') + ' card &middot; ' + esc(last.card) + ' &middot; ' + span(last.line.lo, last.line.hi);
    } else {
      where = (last.steal ? 'Steal roll' : 'Bunt roll') + ' &middot; ' + esc(last.card);
    }
    return '<div class="dice">' + dice + '<span class="number">' + dotted(last.number) + '</span></div>' +
      '<p class="result">' + esc(last.label) + '</p>' +
      '<p class="from">' + where + '</p>' +
      (last.note ? '<p class="flag">' + esc(last.note) + '</p>' : '') +
      (last.text ? '<p class="said">' + esc(last.text) + '</p>' : '');
  }

  function buttons(G) {
    if (G.over) return '<button class="swing" data-do="home">Back to schedule</button>';
    if (G.pending === 'code') {
      var code = G.waiting.code, what = code.hit === 'HR' ? 'home run' : 'triple';
      return '<button class="swing extra" data-act="code">Roll for ' + what + '<small>' + (code.need === 6 ? 'needs a 6' : code.need + ' or higher') + '</small></button>';
    }
    if (G.pending === 'steal') {
      var runner = G.bases[0].batter.card, st = runner.steal;
      var odds = [st.sbRange ? 'SB ' + twoDice(st.sbRange) : null, st.csRange ? 'CS ' + twoDice(st.csRange) : null]
        .filter(Boolean).join(' · ');
      return '<button class="swing steal" data-act="steal">Roll steal: ' + esc(runner.last) +
        '<small>' + (odds || 'no steals on this card') + '</small></button>';
    }
    return '<button class="bunt" data-act="bunt"' + (G.canBunt() ? '' : ' disabled') + '>Bunt</button>' +
      '<button class="swing" data-act="swing">Swing Away</button>';
  }

  function act(type) {
    if (rolling || !current) return;
    var G = current, num = view.num;
    var action = G.roll(type, die);
    // saved before the dice stop tumbling, so a roll can't be taken back
    (saved.live[num] || (saved.live[num] = [])).push(action);
    if (G.over) {
      saved.done[num] = { rows: Game.resultRows(G), line: lines(G), plays: G.plays };
      delete saved.live[num];
      view.round = null;
    }
    store();

    rolling = true;
    var faces = app.querySelectorAll('#roll .die');
    var colors = ['red', 'white', 'green'];
    var count = type === 'code' ? 1 : (type === 'swing' ? 3 : 2);
    var box = app.querySelector('#roll .dice');
    if (type !== 'code' && faces.length !== count) {
      box.innerHTML = colors.slice(0, count).map(function (c) { return dieHtml(0, c); }).join('');
    } else if (type === 'code') {
      box.insertAdjacentHTML('beforeend', '<span class="plus">+</span>' + dieHtml(0, 'white'));
    }
    app.querySelectorAll('.bar button').forEach(function (b) { b.disabled = true; });
    var ticks = 0;
    var timer = setInterval(function () {
      var all = app.querySelectorAll('#roll .die');
      var moving = type === 'code' ? [all[all.length - 1]] : Array.prototype.slice.call(all);
      moving.forEach(function (el) {
        var color = el.classList[1];
        el.outerHTML = dieHtml(die(), color);
      });
      if (++ticks >= 6) {
        clearInterval(timer);
        rolling = false;
        render();
      }
    }, 60);
  }

  // the box score so far, over the game, so Close goes straight back to the next roll
  function showBox() {
    var G = current, g = meta(view.num);
    var rows = Game.resultRows(G);
    // earned runs are charged when a half inning ends, so add this half's to the man pitching
    var earned = G.earned().length;
    rows.forEach(function (r) {
      if (r.pos === 'SP' && r.id === G.fld().pitcher.id) r.er += earned;
    });
    sheet.innerHTML = '<div class="panel"><h3>Box score &middot; ' + (G.half ? 'bottom' : 'top') + ' of inning ' + G.inning + '</h3>' +
      lineScore(g, lines(G), sums(G), { inning: G.inning }) + boxScore(g, rows, null, true) +
      '<button class="plain" data-do="close">Back to the game</button></div>';
    sheet.hidden = false;
    sheet.scrollTop = 0;
  }

  /* ------------------------------------------------------------ cards */
  function showCard(ref) {
    var parts = ref.split(':'), kind = parts[0], id = parts[1];
    var card = kind === 'bat' ? DATA.batting[id] : DATA.pitching[id];
    var rolled = current && current.last && current.last.line && current.last.card === card.name &&
      (current.last.onBatter === (kind === 'bat')) ? current.last.number : null;
    var list = card.ranges.map(function (r) {
      var hit = rolled && r.lo <= rolled && rolled <= r.hi;
      var code = r.code ? ' <span class="code">' + (r.code.hit === 'HR' ? 'H' : 'T') + r.code.need + '</span>' : '';
      var nums = span(r.lo, r.hi);
      var label = Game.LABELS[r.result];
      if (r.result === 'WP') {
        label = 'WP / PB';
      }
      return '<tr class="' + (hit ? 'hit' : '') + (['1B', '2B', '3B', 'HR'].indexOf(r.result) >= 0 ? ' safe' : '') + '"><td>' +
        nums + '</td><td class="l">' + label + code + '</td></tr>';
    }).join('');
    var head = '<h2>' + esc(card.name) + (kind === 'bat' ? fastMark(card) : '') + '</h2>';
    var side = '', foot = '';
    var s = card.stats;
    if (kind === 'bat') {
      head += '<p class="from">B: ' + card.bats + ' / T: ' + card.throws + ' &middot; ' + (card.staff
        ? 'bats with the ' + card.team + ' Team Pitchers card'
        : Object.keys(card.positions).map(function (p) { return p + ' ' + card.positions[p]; }).join(', ')) + '</p>';
      side += card.switch.map(function (r) { return '<span class="switch">' + r + '&rarr;1B</span>'; }).join('');
      var b = card.bunt;
      side += '<p><b>BUNT</b> SAC ' + b.sacRange.join('-') + ' &middot; POP ' + b.popRange.join('-') + ' &middot; LD ' + b.leadRange.join('-') + '</p>';
      var st = card.steal;
      side += '<p><b>STEAL</b> SB ' + (st.sbRange ? twoDice(st.sbRange) : 'none') + ' &middot; CS ' + (st.csRange ? twoDice(st.csRange) : 'none') + '</p>';
      var obp = (s.H + s.BB + s.HBP) / (s.AB + s.BB + s.HBP + s.SF || 1);
      foot = Stats.avg(s.H, s.AB) + ' BA &middot; ' + Stats.avg(s.H + s.x2B + 2 * s.x3B + 3 * s.HR, s.AB) + ' SLG &middot; ' +
        Stats.avg(obp, 1) + ' OBP &middot; ' + s.G + ' G &middot; ' + s.AB + ' AB &middot; ' + s.HR + ' HR &middot; ' + s.SB + ' SB';
    } else {
      head += '<p class="from">' + card.throws + 'HP &middot; ' + s.G + ' G, ' + s.GS + ' GS, ' + s.SV + ' SV</p>';
      side += '<p><b>ERROR BY</b> ' + card.errorTable.filter(function (e) { return e.chances; })
        .map(function (e) { return e.pos + ' ' + (e.lo === e.hi ? e.lo : e.lo + '-' + e.hi); }).join(' &middot; ') + '</p>';
      foot = s.W + '-' + s.L + ' &middot; ' + s.ERA.toFixed(2) + ' ERA &middot; ' + Stats.innings(s.IPouts / 3) + ' IP &middot; ' + s.SO + ' SO';
    }
    sheet.innerHTML = '<div class="card ' + kind + '">' + head + '<table>' + list + '</table>' + side +
      '<p class="from">' + foot + '</p><button class="plain" data-do="close">Close</button></div>';
    sheet.hidden = false;
    sheet.scrollTop = 0;
  }

  /* ------------------------------------------------------------ backup */
  function backup() {
    var name = 'dice-' + DATA.season + '-backup.json';
    var text = JSON.stringify({ app: KEY, done: saved.done, live: saved.live, asHome: saved.asHome });
    var file = new File([text], name, { type: 'application/json' });
    // on a phone the share sheet can put the file in Files or send it; some browsers
    // offer to share and then refuse this kind of file, so download instead
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(function (e) {
        if (e.name !== 'AbortError') download(file, name);        // AbortError: closed by the player
      });
      return;
    }
    download(file, name);
  }

  function download(file, name) {
    var link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  }

  function restore(file) {
    file.text().then(function (text) {
      var s = JSON.parse(text);
      if (s.app !== KEY || !s.done || !s.live) throw new Error('not a backup');
      if (!confirm('Replace the games saved on this device with the backup?')) return;
      saved = { done: s.done, live: s.live, asHome: s.asHome };
      store();
      render();
    }).catch(function () { alert('That is not a backup file from this app.'); });
  }

  /* ------------------------------------------------------------ events */
  function render() {
    app.innerHTML = view.name === 'home' ? home() : gameScreen();
  }

  function goHome() {
    view.name = 'home';
    current = null;
    render();
    window.scrollTo(0, 0);
  }

  document.addEventListener('click', function (event) {
    var el = event.target.closest('[data-do],[data-act],[data-open],[data-tab],[data-card],[data-team],[data-round]');
    if (event.target === sheet) { sheet.hidden = true; return; }
    if (!el) return;
    var what = el.getAttribute('data-do');
    if (el.hasAttribute('data-act')) return act(el.getAttribute('data-act'));
    if (what === 'close') { sheet.hidden = true; return; }
    if (rolling) return;
    if (el.hasAttribute('data-open')) { var which = el.getAttribute('data-open'); return open(which === 'AS' ? 'AS' : Number(which)); }
    if (el.hasAttribute('data-round')) { view.round = Number(el.getAttribute('data-round')); return render(); }
    if (el.hasAttribute('data-tab')) { view.tab = el.getAttribute('data-tab'); return render(); }
    if (el.hasAttribute('data-team')) { view.team = el.getAttribute('data-team') || null; return render(); }
    if (el.hasAttribute('data-card')) return showCard(el.getAttribute('data-card'));
    if (what === 'home') return goHome();
    if (what === 'box') return showBox();
    if (what === 'play') { current = Game.create(DATA, meta(view.num)); render(); window.scrollTo(0, 0); return; }
    if (what === 'restart' && confirm('Throw away this game and start it over?')) {
      delete saved.live[view.num];
      delete saved.done[view.num];
      store();
      return open(view.num);
    }
    if (what === 'replay' && confirm('Erase this result and play the game again?')) {
      delete saved.done[view.num];
      store();
      return open(view.num);
    }
    if (what === 'reset') return reset();
    if (what === 'unreset') return unreset();
    if (what === 'backup') return backup();
    if (what === 'restore') return document.getElementById('file').click();
  });

  document.addEventListener('change', function (event) {
    if (event.target.id === 'file' && event.target.files[0]) restore(event.target.files[0]);
    if (event.target.id === 'round') { view.round = Number(event.target.value); render(); }
  });

  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
})();
