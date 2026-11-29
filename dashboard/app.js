// Token Radar dashboard: renders window.RADAR (written by main.ts) with no network.
// Filters, sorting and the detail view all run locally; the URL query can preset them
// (?q=, ?cat=, ?chain=, ?wl=1, ?mintvl=, ?sort=, ?detail=<slug>) so a view can be shared.
(function () {
  'use strict';
  var R = window.RADAR;
  var rows = R.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function moneyFull(n) { return '$' + n.toLocaleString('en-US'); }
  function pct(v) {
    if (v === null || v === undefined) return '<span class="flat">—</span>';
    var cls = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
    var sign = v > 0 ? '+' : '';
    return '<span class="' + cls + '">' + sign + v.toFixed(1) + '%</span>';
  }
  function ageText(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + ' yrs';
    return days + ' days';
  }
  function multText(m) { return m.toFixed(2) + '×'; }

  // Header stats.
  var c = R.counts;
  $('stats').innerHTML =
    stat(c.protocols, 'protocols scanned') +
    stat(c.ranked, 'pre-token ranked') +
    stat(c.watchlist + '/' + c.watchlist, 'watchlist covered') +
    stat(c.early, 'early, below floor') +
    stat(c.live, 'live-token set aside');
  function stat(v, label) { return '<div class="stat"><b>' + v + '</b><span>' + label + '</span></div>'; }

  // Filter options from the data itself.
  var cats = {}, chains = {};
  rows.forEach(function (r) {
    if (r.category) cats[r.category] = (cats[r.category] || 0) + 1;
    r.chains.forEach(function (ch) { chains[ch] = (chains[ch] || 0) + 1; });
  });
  fillSelect($('cat'), cats);
  fillSelect($('chain'), chains);
  function fillSelect(sel, counts) {
    Object.keys(counts).sort().forEach(function (k) {
      var o = document.createElement('option');
      o.value = k;
      o.textContent = k + ' (' + counts[k] + ')';
      sel.appendChild(o);
    });
  }

  // Preset from the query string (shareable views; also how the screenshots were taken).
  var qs = new URLSearchParams(location.search);
  if (qs.get('q')) $('q').value = qs.get('q');
  if (qs.get('cat')) $('cat').value = qs.get('cat');
  if (qs.get('chain')) $('chain').value = qs.get('chain');
  if (qs.get('mintvl')) $('mintvl').value = qs.get('mintvl');
  if (qs.get('sort')) $('sort').value = qs.get('sort');
  if (qs.get('wl') === '1') $('wl').checked = true;

  var selected = null;

  function currentRows() {
    var q = $('q').value.trim().toLowerCase();
    var cat = $('cat').value;
    var chain = $('chain').value;
    var minTvl = Number($('mintvl').value || 0);
    var wlOnly = $('wl').checked;
    var out = rows.filter(function (r) {
      if (wlOnly && !r.on_watchlist) return false;
      if (cat && r.category !== cat) return false;
      if (chain && r.chains.indexOf(chain) === -1) return false;
      if (r.tvl_usd < minTvl) return false;
      if (q) {
        var hay = (r.name + ' ' + (r.category || '') + ' ' + r.chains.join(' ') + ' ' + r.slug).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    var sort = $('sort').value;
    if (sort === 'tvl') out.sort(function (a, b) { return b.tvl_usd - a.tvl_usd || a.rank - b.rank; });
    else if (sort === 'growth') out.sort(function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d) || a.rank - b.rank; });
    else if (sort === 'age') out.sort(function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days) || a.rank - b.rank; });
    else out.sort(function (a, b) { return a.rank - b.rank; });
    return out;
  }

  function renderBoard() {
    var list = currentRows();
    $('shown').textContent = 'showing ' + list.length + ' of ' + rows.length + ' ranked protocols';
    var html = list.map(function (r) {
      var badge = r.on_watchlist ? '<span class="badge">watchlist</span>' : '';
      var sel = selected === r.slug ? ' class="sel"' : '';
      return '<tr data-slug="' + esc(r.slug) + '"' + sel + '>' +
        '<td class="num">' + r.rank + '</td>' +
        '<td class="wrap"><span class="pname">' + esc(r.name) + '</span>' + badge + '</td>' +
        '<td class="wrap">' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + esc(r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '')) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num">' + multText(r.model.multiple) + '</td>' +
        '<td class="num val">' + money(r.implied_value_usd) + '</td></tr>';
    }).join('');
    $('rows').innerHTML = html || '<tr><td colspan="9">No protocol matches these filters.</td></tr>';
    Array.prototype.forEach.call($('rows').querySelectorAll('tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { select(tr.getAttribute('data-slug')); });
    });
  }

  function select(slug) {
    selected = slug;
    renderBoard();
    renderDetail(bySlug[slug]);
  }

  function renderDetail(r) {
    if (!r) return;
    var m = r.model;
    var multSrc = m.multiple_source === 'category'
      ? 'category median, ' + m.multiple_peers + ' peers'
      : 'global median';
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    $('detail').innerHTML =
      '<h3>' + esc(r.name) + '</h3>' +
      '<p class="sub">Rank #' + r.rank + ' · ' + esc(r.category || 'uncategorised') + (r.on_watchlist ? ' · on the house watchlist' : ' · early radar, below the $50M floor') + '</p>' +
      '<dl class="kv">' +
      '<dt>TVL</dt><dd>' + moneyFull(r.tvl_usd) + '</dd>' +
      '<dt>7d change</dt><dd>' + (r.change_7d === null ? 'unreported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%') + '</dd>' +
      '<dt>Tracked since</dt><dd>' + esc(r.listed_at || 'unreported') + '</dd>' +
      '<dt>No token for</dt><dd>' + ageText(r.age_days) + '</dd>' +
      '<dt>Chains</dt><dd>' + esc(r.chains.slice(0, 4).join(', ') + (r.chains.length > 4 ? ' +' + (r.chains.length - 4) + ' more' : '') || '—') + '</dd>' +
      '</dl>' +
      '<div class="breakdown">' +
      '<div class="row"><span>TVL</span><span>' + money(r.tvl_usd) + '</span></div>' +
      '<div class="row"><span>× multiple (' + multSrc + ')</span><span>' + multText(m.multiple) + '</span></div>' +
      '<div class="row"><span>× growth (7-day TVL change)</span><span>' + multText(m.growth_multiplier) + '</span></div>' +
      '<div class="row"><span>× maturity (time with no token)</span><span>' + multText(m.maturity_multiplier) + '</span></div>' +
      '<div class="row"><span>× chain breadth (' + r.chains.length + ' chains)</span><span>' + multText(m.breadth_multiplier) + '</span></div>' +
      '<div class="row total"><span>Implied launch value</span><b>' + moneyFull(r.implied_value_usd) + '</b></div>' +
      '</div>' +
      '<h4>How to farm it</h4><ol class="steps">' + steps + '</ol>';
  }

  // Model cards: the formula's parts, with the constants the program ran.
  var M = R.model;
  $('modelgrid').innerHTML =
    card('Category multiple', 'The median market-cap-to-TVL ratio of the category’s live-token protocols in this snapshot (' + R.counts.calibration_peers + ' peers). Categories with fewer than ' + M.category_min_peers + ' peers use the global median, ' + R.global_median_ratio.toFixed(3) + '×. Thin categories are blended toward that median and every multiple is clamped to ' + M.multiple_min + '–' + M.multiple_max + '×.') +
    card('Growth', '1 + the 7-day TVL change (clamped to ' + M.growth_floor + '%…' + M.growth_cap + '%) × ' + M.growth_weight + '. A protocol gaining TVL fast is worth more at launch than one bleeding it; unreported growth counts as flat.') +
    card('Maturity', M.maturity_floor + ' + ' + M.maturity_range + ' × min(days tracked, ' + M.maturity_days + ') / ' + M.maturity_days + '. The longer a protocol has run with no token, the larger the user base a launch would distribute to; unknown listing dates count as ' + M.unknown_age_days + ' days.') +
    card('Chain breadth', '1 + ' + M.breadth_per_chain + ' per extra chain, up to ' + M.breadth_max_chains + '. A protocol live on many chains reaches more wallets than one on a single chain.');
  function card(t, body) { return '<div class="mcard"><b>' + t + '</b><p>' + body + '</p></div>'; }
  $('modelnote').textContent =
    'Model ' + M.version + ', run on the sealed snapshot of ' + R.as_of + '. Every ranked protocol records no token (no market cap, no CoinGecko id, no symbol) and is not a wrapped, staked or bridged product of a token that trades — the house watchlist rule as far as the snapshot’s ten fields carry it (the snapshot does not record parent protocols), applied below the $50M floor as well. Protocols whose token already trades are never ranked; they appear only in the calibration table below.';

  // Live calibration table + category chips.
  $('liverows').innerHTML = R.live.map(function (p) {
    return '<tr><td><span class="pname">' + esc(p.name) + '</span></td><td>' + esc(p.category || '—') + '</td>' +
      '<td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd) + '</td>' +
      '<td class="num">' + p.ratio.toFixed(2) + '×</td></tr>';
  }).join('');
  $('catgrid').innerHTML = R.categories.map(function (ct) {
    return '<span class="cat"><b>' + esc(ct.category) + '</b> · ' + ct.peers + ' peers · median ' +
      (ct.median_ratio === null ? '—' : ct.median_ratio.toFixed(2) + '×') + ' · uses ' + ct.multiple_used.toFixed(2) + '×</span>';
  }).join('');

  $('footline').textContent =
    'Snapshot: ' + R.source + ' · watchlist floor ' + moneyFull(R.floor_usd) + ' · ' + c.ranked +
    ' protocols ranked, all ' + c.watchlist + ' watchlist protocols covered.';

  ['q', 'cat', 'chain', 'mintvl', 'sort', 'wl'].forEach(function (id) {
    $(id).addEventListener('input', renderBoard);
    $(id).addEventListener('change', renderBoard);
  });
  $('reset').addEventListener('click', function () {
    $('q').value = ''; $('cat').value = ''; $('chain').value = '';
    $('mintvl').value = '0'; $('sort').value = 'rank'; $('wl').checked = false;
    renderBoard();
  });

  renderBoard();
  var detailSlug = qs.get('detail');
  if (detailSlug && bySlug[detailSlug]) select(detailSlug);
  else if (rows.length > 0) select(rows[0].slug);

  // ?view=model or ?view=live focuses that section (shareable views).
  var view = qs.get('view');
  if (view === 'model' || view === 'live') {
    document.querySelector('.layout').style.display = 'none';
    document.querySelector('.controls').style.display = 'none';
    if (view === 'live') document.getElementById('modelpanel').style.display = 'none';
  }
})();
