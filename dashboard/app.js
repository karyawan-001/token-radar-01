// Launch Radar's page. It reads window.LAUNCH_RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, the filters, the per-protocol drawer
// and the live-token table. No network: every byte it shows arrived in data.js.
(function () {
  'use strict';

  var DATA = window.LAUNCH_RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, picked: null };

  var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return money.format(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function ageLabel(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + ' yrs';
    return Math.max(0, Math.round(days)) + ' days';
  }
  // The drawer names the first few chains and counts the rest, so a protocol
  // on a dozen chains does not push the farm plan off the screen.
  function chainSummary(chains) {
    var list = chains || [];
    if (list.length === 0) return 'an unnamed chain';
    if (list.length <= 4) return list.join(', ');
    return list.slice(0, 4).join(', ') + ' + ' + (list.length - 4) + ' more';
  }
  // The model's arithmetic, re-run here so the drawer can check its own row
  // against the number board.json carries. Same factors, same order.
  function recompute(row, m) {
    var g = Math.min(m.growth_high, Math.max(m.growth_low, row.change_7d === null ? 0 : row.change_7d));
    var gf = 1 + (g / 100) * m.growth_weight;
    var age = row.age_days === null ? m.unknown_age_days : row.age_days;
    var sf = m.season_floor + (Math.min(Math.max(age, 0), m.season_days) / m.season_days) * m.season_span;
    var cf = 1 + (Math.min(Math.max((row.chains || []).length, 1), m.chain_cap) - 1) * m.chain_bonus;
    return Math.max(1, Math.round(row.tvl_usd * m.slice * gf * sf * cf));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var p = new URLSearchParams(hash);
    if (p.get('q')) state.q = p.get('q');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('tab')) state.tab = p.get('tab');
    if (p.get('p')) state.picked = p.get('p');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.tab !== 'pre-token') p.set('tab', state.tab);
    if (state.picked) p.set('p', state.picked);
    var next = p.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortRows(list) {
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (state.sort === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (state.sort === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (state.sort === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (state.sort === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function topbar() {
    return el('header', { class: 'topbar' },
      el('div', { class: 'brand' }, el('span', { class: 'radar-dot', 'aria-hidden': 'true' }),
        el('span', { class: 'brand-name' }, 'Launch ', el('em', { text: 'Radar' }))),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'DefiLlama protocol index'),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function hero() {
    var top = DATA.rows[0];
    var median = DATA.rows.length ? DATA.rows[Math.floor(DATA.rows.length / 2)].implied_value_usd : 0;
    return el('section', { class: 'hero' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by what a launch could be worth' }),
        el('p', null,
          'The watchlist is the floor: every protocol with at least $', el('strong', { text: Math.round(DATA.floor_usd / 1e6) + 'M' }),
          ' of TVL that records no token. The early radar adds ', el('strong', { text: String(DATA.early_size) }),
          ' pre-token protocols below that floor. Implied value is a model built from the snapshot alone — ',
          el('strong', { text: 'never a promise, and never a prediction of a launch.' }))
      ),
      el('div', null,
        top ? el('div', { class: 'spotlight' },
          el('span', { class: 'kicker', text: 'Rank 1 — highest implied value' }),
          el('span', { class: 'big', text: top.name }),
          el('span', { class: 'value', text: usd(top.implied_value_usd) }),
          el('span', { class: 'note', text: (top.category || 'Other') + ' · ' + usd(top.tvl_usd) + ' TVL · ' + pct(top.change_7d) + ' over 7 days · ' + ageLabel(top.age_days) + ' listed' })
        ) : null,
        el('div', { class: 'stats' },
          el('div', { class: 'stat' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
          el('div', { class: 'stat' }, el('span', { text: 'Pre-token rows' }), el('b', { text: String(DATA.board_size) })),
          el('div', { class: 'stat' }, el('span', { text: 'Early rows below floor' }), el('b', { text: String(DATA.early_size) })),
          el('div', { class: 'stat' }, el('span', { text: 'Median implied value' }), el('b', { text: usd(median) }))
        )
      )
    );
  }

  function toolbar() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      cats.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var sortName = state.sort === 'name' ? 'name' : state.sort === 'tvl' ? 'TVL' : state.sort === 'growth' ? '7-day growth' : state.sort === 'age' ? 'age' : 'implied value';
    var shown = state.tab === 'pre-token' ? visibleRows().length + ' of ' + DATA.board_size + ' rows shown · sorted by ' + sortName : DATA.live.length + ' live-token protocols';
    return el('div', { class: 'toolbar' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('span', { class: 'lbl', text: 'Token status' }), el('div', { class: 'seg' }, pre, live)),
      el('span', { class: 'shown', text: shown })
    );
  }

  function sortTh(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label, state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' ▼' : ' ▲' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortRows(visibleRows());
    if (list.length === 0) {
      return el('div', { class: 'card' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'btn hot', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })
      ));
    }
    var top = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : pct(r.change_7d);
      var gCls = r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down';
      tbody.appendChild(el('tr', {
        class: r.rank <= 3 ? 'top3' : null,
        'data-picked': state.picked === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDrawer(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(r.slug); } }
      },
        el('td', null, el('span', { class: 'rank-badge', text: String(r.rank) })),
        el('td', null, el('div', { class: 'who' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + ((r.chains || []).slice(0, 2).join(', ') || 'unnamed chain') })
        )),
        el('td', { class: 'num', text: usd(r.tvl_usd) }),
        el('td', { class: 'num ' + gCls, text: growth }),
        el('td', { class: 'num', text: ageLabel(r.age_days) }),
        el('td', null, el('div', { class: 'value-cell' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / top) * 100)) + '%' })),
          el('span', { class: 'num', text: usd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'tag', text: 'no token on record' }))
      ));
    });
    return el('div', { class: 'card' },
      el('div', { class: 'scroll' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.' }),
          el('thead', null, el('tr', null,
            sortTh('implied', 'Rank'), sortTh('name', 'Protocol'), sortTh('tvl', 'TVL'), sortTh('growth', '7d'),
            sortTh('age', 'Age'), sortTh('implied', 'Implied value'), el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'tag live', text: 'trades' })),
        el('td', null, el('div', { class: 'who' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + ((r.chains || []).slice(0, 2).join(', ') || 'unnamed chain') }))),
        el('td', { class: 'num', text: usd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'up' : 'down'), text: pct(r.change_7d) }),
        el('td', { class: 'num', text: usd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'tag live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'card' },
      el('div', { class: 'scroll' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They sit apart from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function explainer() {
    var m = DATA.model;
    return el('section', { class: 'card explainer' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'One function scores every row, from the snapshot figures only. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x ' + m.slice + ' x (1 + clamp(change_7d, ' + m.growth_low + ', ' + m.growth_high + ') / 100 x ' + m.growth_weight + ') x (' + m.season_floor + ' + min(age_days, ' + m.season_days + ') / ' + m.season_days + ' x ' + m.season_span + ') x (1 + (min(chains, ' + m.chain_cap + ') - 1) x ' + m.chain_bonus + ') )'
      ),
      el('p', { class: 'sub', text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed — the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. A protocol on more chains earns a small bonus, capped at ' + m.chain_cap + ' chains.' }),
      el('p', { class: 'caveat', text: 'Wording matters: the snapshot says a protocol records no token, never that it has none. A protocol on this board may still hold a token its record does not carry, and no row here predicts whether or when a token is issued.' })
    );
  }

  var scrim = el('div', { class: 'scrim', hidden: '', onclick: closeDrawer });
  var drawer = el('aside', { class: 'drawer', hidden: '', 'aria-label': 'Protocol detail' });

  function closeDrawer() {
    state.picked = null;
    writeHash();
    drawer.setAttribute('hidden', '');
    scrim.setAttribute('hidden', '');
    render();
  }

  function openDrawer(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.picked = slug;
    writeHash();
    drawer.textContent = '';
    var checked = recompute(row, DATA.model);
    drawer.appendChild(el('div', { class: 'drawer-head' },
      el('div', null,
        el('span', { class: 'tag', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + chainSummary(row.chains) })
      ),
      el('button', { class: 'x', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: closeDrawer })
    ));
    drawer.appendChild(el('section', { class: 'drawer-sec' },
      el('h3', { text: 'Implied value — the model, step by step' }),
      el('div', { class: 'grid-facts' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { text: usd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { text: pct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { text: ageLabel(row.age_days) })),
        el('div', null, el('span', { text: 'Chains' }), el('b', { text: String((row.chains || []).length) })),
        el('div', null, el('span', { text: 'Growth factor' }), el('b', { text: String(row.growth_factor) })),
        el('div', null, el('span', { text: 'Season factor' }), el('b', { text: String(row.season_factor) })),
        el('div', null, el('span', { text: 'Chain factor' }), el('b', { text: String(row.chain_factor) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { text: usd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Re-run in this page: ' + usd(checked) + (checked === row.implied_value_usd ? ' — the same number board.json carries. An estimate, not a price.' : ' — a mismatch, so the data would be stale.') })
    ));
    drawer.appendChild(el('section', { class: 'drawer-sec' },
      el('h3', { text: 'Farm plan — five steps' }),
      el('ol', { class: 'plan' }, (row.farm_steps || []).map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'price', text: tail }));
      }))
    ));
    drawer.removeAttribute('hidden');
    scrim.removeAttribute('hidden');
    render();
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'wrap' });
    shell.appendChild(topbar());
    shell.appendChild(hero());
    shell.appendChild(toolbar());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(explainer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!scrim.isConnected) app.appendChild(scrim);
    if (!drawer.isConnected) app.appendChild(drawer);
    if (state.picked) {
      var row = DATA.rows.filter(function (r) { return r.slug === state.picked; })[0];
      if (row && drawer.hasAttribute('hidden')) openDrawer(state.picked);
    }
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !drawer.hasAttribute('hidden')) closeDrawer();
  });
})();
