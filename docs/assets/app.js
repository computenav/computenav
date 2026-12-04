/* ComputeNAV dashboard: renders docs/data/latest.json + history.json, and news.json.
 * No numbers are hard-coded here; everything comes from the JSON.
 * null / undefined / NaN are always shown as "—", never as 0. */
(function () {
  "use strict";
  var DASH = "\u2014";
  var TZ = "America/Los_Angeles";
  var MODEL_KEYS = ["H100_SXM", "H100_PCIe", "A100_80GB", "A100_40GB"];   // composite members
  var SUB_KEYS = ["MI300X", "SEA"];                                        // separate sub-indices, not in composite
  function subKeys(L) { return SUB_KEYS.filter(function (k) { return !!((L && L.models) || {})[k]; }); }
  var LEG_NAMES = { market: "market", income: "income", cost: "cost" };
  var COLORS = { COMPOSITE: "#1d2330", H100_SXM: "#2f5bd3", H100_PCIe: "#0f9d8a", A100_80GB: "#d97706", A100_40GB: "#b42318", MI300X: "#7c3aed", SEA: "#0f766e" };

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function usd(v, d) {
    if (!isNum(v)) return DASH;
    d = d == null ? 2 : d;
    return "$" + v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function int(v) { return isNum(v) ? String(v) : DASH; }
  function pct(v) { return isNum(v) ? (Math.round(v * 1000) / 10) + "%" : DASH; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtPT(s) {
    if (!s) return DASH;
    var d = new Date(s);
    if (isNaN(d.getTime())) return esc(s);
    var p = new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZoneName: "short"
    }).formatToParts(d).reduce(function (a, x) { a[x.type] = x.value; return a; }, {});
    var hh = p.hour === "24" ? "00" : p.hour;
    return p.year + "-" + p.month + "-" + p.day + " " + hh + ":" + p.minute + ":" + p.second + " " + (p.timeZoneName || "PT") + " (Silicon Valley time)";
  }
  function $(id) { return document.getElementById(id); }
  function hiddenHTML() { return "Hidden"; }
  function smallHTML(n) { return "<span class='skip'>Insufficient sample (n=" + int(n) + ")</span>"; }
  function isStale(obj) { return !!(obj && (obj.stale || obj.carried_forward)); }
  function isDodExcluded(p) { return !!(p && (p.dod_excluded || p.stale || p.carried_forward)); }
  function staleBadge(obj) {
    if (!isStale(obj)) return "";
    var tip = obj.carry_reason || (obj.carried_from_asof ? "Carried from " + obj.carried_from_asof : "Publication guard");
    return "<span class='badge stale' title='" + esc(tip) + "'>Stale / carried forward</span>";
  }
  function lastComparable(H, key, before) {
    var pts = ((H && H.series && H.series[key]) || {}).points || [];
    var best = null;
    pts.forEach(function (p) {
      if (p && p.asof_date_pt && (!before || p.asof_date_pt < before)
          && !isDodExcluded(p) && !p.nav_hidden && isNum(p.nav_indicative_usd)) {
        best = p;
      }
    });
    return best;
  }
  function dodHTML(cur, prev, excluded) {
    if (excluded) return "<div class='dod skipped'>Day-over-day change omitted (stale / carried forward)</div>";
    if (!isNum(cur) || !prev || !isNum(prev.nav_indicative_usd) || prev.nav_indicative_usd === 0) return "";
    var chg = (cur - prev.nav_indicative_usd) / prev.nav_indicative_usd;
    var sign = chg > 0 ? "+" : "";
    return "<div class='dod'>" + sign + (Math.round(chg * 1000) / 10) + "% vs " + esc(prev.asof_date_pt) + "</div>";
  }

  function getJSON(url) {
    return fetch(url + "?v=" + Date.now(), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error(url + " HTTP " + r.status);
      return r.json();
    });
  }

  function renderProps(L) {
    var h = L.source_health || [];
    var ok = h.filter(function (s) { return s.ok; }).length;
    var skipped = h.filter(function (s) { return s.skipped; }).length;
    var failed = h.length - ok - skipped;
    var fx = L.fx || {};
    var oc = L.official_observation_counts;
    var items = [
      ["Last updated (PT)", fmtPT(L.computed_at_pt)],
      ["As-of date (PT)", esc(L.asof_date_pt || DASH)],
      ["Run ID", esc(L.run_id || DASH)],
      ["Sold transactions today", int(L.sold_count_today)],
      ["Currency", "All values in USD<br><span class='en'>non-USD sources converted at the daily FX rate, as of " + fmtPT(fx.asof_utc) + "</span>"],
      ["Sources", ok + " ok / " + failed + " failed / " + skipped + " skipped"],
      ["Observations (not published)", int(L.observation_count) + (oc ?
        "<br><span class='en'>used officially: market " + int(oc.market) + " · income " + int(oc.income) + " · cost " + int(oc.cost_new) + "</span>" : "")]
    ];
    $("props").innerHTML = items.map(function (it) {
      return "<div><dt>" + it[0] + "</dt><dd>" + it[1] + "</dd></div>";
    }).join("");
  }

  function nvidiaCardInner(k, m, H, asof) {
    if (!m) return { html: "<div class='v'>" + DASH + "</div><div class='l'>" + k + "</div><div class='d'>No data</div>", warn: true };
    var ins = m.insufficient_sample || {};
    var legNames = [], small = [];
    ["market", "income", "cost"].forEach(function (lg) {
      var n = m[lg + "_n"];
      if (isNum(n) && n > 0) legNames.push(LEG_NAMES[lg]);
      if (ins[lg]) small.push(LEG_NAMES[lg] + " n=" + n);
    });
    var partial = legNames.length < 3;
    var detail = partial ? ("Only " + (legNames.join(" + ") || DASH) + " (" + legNames.length + " of 3 methods); not directly comparable")
                         : "Market / income / cost, equal-weight";
    if (small.length) detail += "<br>Not published (n&lt;3): " + esc(small.join(", "));
    var hidden = !!m.nav_hidden;
    if (hidden && m.nav_hidden_reason) detail = esc(m.nav_hidden_reason) + "<br>" + detail;
    var stale = isStale(m);
    var dod = hidden ? "" : dodHTML(m.nav_indicative_usd, lastComparable(H, k, asof), isDodExcluded(m));
    var html = "<div class='v'>" + (hidden ? hiddenHTML() : usd(m.nav_indicative_usd)) +
      "</div><div class='l'>" + esc(m.label || k) + (stale ? "<br>" + staleBadge(m) : "") + "</div>" + dod + "<div class='d'>" + detail + "</div>";
    return { html: html, warn: partial || hidden || stale };
  }

  function nvidiaCardHTML(k, m, H, asof, cls) {
    var inner = nvidiaCardInner(k, m, H, asof);
    return "<div class='metric" + (cls ? " " + cls : "") + (inner.warn ? " warn" : "") + "'>" + inner.html + "</div>";
  }

  function compositeCardInner(c, H, asof) {
    var cHidden = !!c.nav_hidden;
    var cStale = isStale(c);
    var cDod = cHidden ? "" : dodHTML(c.nav_indicative_usd, lastComparable(H, "COMPOSITE", asof), isDodExcluded(c));
    var excluded = c.excluded_subindices || [];
    var exclNote = "";
    if (excluded.indexOf("MI300X") >= 0 || excluded.indexOf("SEA") >= 0) {
      var parts = [];
      if (excluded.indexOf("MI300X") >= 0) parts.push("AMD Instinct MI300X");
      if (excluded.indexOf("SEA") >= 0) parts.push("the Southeast Asia GPU basket");
      exclNote = " " + parts.join(" and ") + (parts.length > 1 ? " are separate sub-indices and are not included." : " is a separate sub-index and is not included.");
    }
    var html = "<div class='v'>" + (cHidden ? hiddenHTML() : usd(c.nav_indicative_usd)) +
      "</div><div class='l'>" + esc(c.label || "Composite") + (isStale(c) ? "<br>" + staleBadge(c) : "") + "</div>" + cDod + "<div class='d'>" +
      (cHidden && c.nav_hidden_reason ? esc(c.nav_hidden_reason) + "<br>" : "") +
      "Equal-weight mean of the four NVIDIA sub-indices (" + int(c.n_models) + " models with a value); installed-base weights to be calibrated." +
      exclNote + "</div>";
    return { html: html, warn: cHidden || cStale };
  }

  function compositeCardHTML(c, H, asof, cls) {
    var inner = compositeCardInner(c, H, asof);
    return "<div class='metric " + (cls || "primary") + (inner.warn ? " warn" : "") + "'>" + inner.html + "</div>";
  }

  function hiddenPrintsCardHTML(c, hiddenModels, H, asof) {
    var sections = [];
    if (c && c.nav_hidden) sections.push(compositeCardInner(c, H, asof).html);
    (hiddenModels || []).forEach(function (row) {
      sections.push(nvidiaCardInner(row.key, row.model, H, asof).html);
    });
    if (!sections.length) return "";
    return "<div class='metric hidden-print warn merged-hidden'>" + sections.join("<hr class='hidden-split'>") + "</div>";
  }

  function renderMetrics(L, H) {
    var asof = L.asof_date_pt;
    var c = L.composite || {};
    var html = "";
    // Hidden composite / model NAVs are shown next to MI300X and the SEA card, not here.
    if (!c.nav_hidden) html += compositeCardHTML(c, H, asof, "primary");
    MODEL_KEYS.forEach(function (k) {
      var m = (L.models || {})[k];
      if (m && m.nav_hidden) return;
      html += nvidiaCardHTML(k, m, H, asof, "");
    });
    if (!html) html = "<p class='note'>All NVIDIA composite prints for today are in the section below (hidden under the small-sample rule).</p>";
    $("metrics").innerHTML = html;
  }

  function mi300xCardHTML(m, H, asof) {
    var ins = m.insufficient_sample || {};
    var hidden = !!m.nav_hidden, stale = isStale(m);
    function legRow(lg, title, extra) {
      var n = m[lg + "_n"], val;
      if (!isNum(n) || n === 0) val = "<span class='skip'>" + (lg === "market" && m.market_note ? "Insufficient samples (n=0)" : "No data (n=0)") + "</span>";
      else if (ins[lg]) val = smallHTML(n) + " <span class='en'>hidden</span>";
      else val = "<strong>" + usd(m[lg + "_usd"]) + "</strong> <span class='en'>(n=" + int(n) + ")</span>";
      return "<tr><th scope='row'>" + title + "</th><td>" + val + (extra ? "<br><span class='en'>" + extra + "</span>" : "") + "</td></tr>";
    }
    var incExtra = "<span class='badge calib'>" + esc(m.income_note || "Parameters to be calibrated (placeholder assumptions)") + "</span>" +
      (!ins.income && isNum(m.rental_median_usd_per_hour) ? " · rent median " + usd(m.rental_median_usd_per_hour, 2) + " /GPU-hr" : "");
    var dod = hidden ? "" : dodHTML(m.nav_indicative_usd, lastComparable(H, "MI300X", asof), isDodExcluded(m));
    return "<div class='metric sub" + (hidden || stale ? " warn" : "") + "'>" +
      "<div class='l'>" + esc(m.label || "MI300X") + (stale ? "<br>" + staleBadge(m) : "") + "</div>" +
      "<div class='v'>" + (hidden ? hiddenHTML() : usd(m.nav_indicative_usd)) + " <small>indicative NAV, USD per card</small></div>" + dod +
      (hidden && m.nav_hidden_reason ? "<div class='d'>" + esc(m.nav_hidden_reason) + "</div>" : "") +
      "<table class='legs'><tbody>" +
      legRow("market", "Market approach", m.market_note ? esc(m.market_note) : "") +
      legRow("income", "Income approach", incExtra) +
      legRow("cost", "Cost approach", ins.cost ? "Not published: fewer than 3 observations" : "") +
      "</tbody></table>" +
      "<div class='d'>Separate sub-index: not part of the NVIDIA composite. Quality flags: " + esc(qualityText(m.quality_flag)) + "</div></div>";
  }

  function seaCardHTML(m, H, asof) {
    var hidden = !!m.nav_hidden, stale = isStale(m);
    var dod = hidden ? "" : dodHTML(m.nav_indicative_usd, lastComparable(H, "SEA", asof), isDodExcluded(m));
    var countries = (m.sea_countries || []).join(", ") || "Singapore, Malaysia, Indonesia, Vietnam";
    var counts = m.sea_official_observation_counts || {};
    var memberOrder = m.sea_member_keys || ["H100_SXM", "H100_PCIe", "A100_80GB", "A100_40GB", "H200"];
    var members = m.sea_members || {};
    var rows = memberOrder.map(function (k) {
      var s = members[k] || {};
      var ins = s.insufficient_sample || {};
      var bits = [];
      ["market", "income", "cost"].forEach(function (lg) {
        var n = s[lg + "_n"];
        if (isNum(n) && n > 0) bits.push(LEG_NAMES[lg] + " n=" + int(n) + (ins[lg] ? " hidden" : ""));
      });
      var val;
      if (s.nav_hidden) {
        var nInc = isNum(s.income_n) ? s.income_n : 0;
        val = (nInc > 0 && nInc < 3 ? smallHTML(nInc) : "<span class='skip'>Hidden</span>");
      } else if (!isNum(s.nav_indicative_usd)) {
        val = "<span class='skip'>No data (n=0)</span>";
      } else {
        val = "<strong>" + usd(s.nav_indicative_usd) + "</strong>";
      }
      var regions = (s.regions || []).join(", ") || DASH;
      return "<tr><th scope='row'>" + esc(s.label || k) + "</th><td>" + val +
        "<br><span class='en'>" + esc(bits.join(", ") || "no official observations") + " · regions " + esc(regions) + "</span></td></tr>";
    }).join("");
    return "<div class='metric sub sea" + (hidden || stale ? " warn" : "") + "'>" +
      "<div class='l'>" + esc(m.label || "Southeast Asia GPU") + (stale ? "<br>" + staleBadge(m) : "") + "</div>" +
      "<div class='v'>" + (hidden ? hiddenHTML() : usd(m.nav_indicative_usd)) + " <small>indicative NAV, USD per card</small></div>" + dod +
      (hidden && m.nav_hidden_reason ? "<div class='d'>" + esc(m.nav_hidden_reason) + "</div>" : "") +
      "<div class='d'>Equal-weight mean of regional model NAVs from local-cloud official lists in " + esc(countries) +
      ". China is not included. Official observations today: income n=" + int(counts.income) +
      ", market n=" + int(counts.market) + ", cost n=" + int(counts.cost) + ".</div>" +
      "<table class='legs'><tbody>" + rows + "</tbody></table>" +
      "<div class='d'>Separate sub-index: not part of the NVIDIA composite. " +
      "<span class='badge calib'>" + esc(m.income_note || "Parameters to be calibrated (placeholder assumptions)") + "</span><br>Quality flags: " +
      esc(qualityText(m.quality_flag)) + "</div></div>";
  }

  function renderSubindices(L, H) {
    var el = $("subindices");
    if (!el) return;
    var asof = L.asof_date_pt, c = L.composite || {}, html = "";
    var keys = subKeys(L);
    keys.forEach(function (k) {
      var m = (L.models || {})[k];
      if (!m) return;
      if (k === "SEA") html += seaCardHTML(m, H, asof);
      else html += mi300xCardHTML(m, H, asof);
    });
    // Hidden NVIDIA composite / model NAVs share one card (composite on top,
    // each hidden model below, divided by a thin rule) so a tall empty
    // composite card does not sit beside the sub-index method tables.
    var hiddenModels = [];
    MODEL_KEYS.forEach(function (k) {
      var m = (L.models || {})[k];
      if (m && m.nav_hidden) hiddenModels.push({ key: k, model: m });
    });
    html += hiddenPrintsCardHTML(c, hiddenModels, H, asof);
    if (!html) { el.parentNode.hidden = true; return; }
    el.parentNode.hidden = false;
    el.innerHTML = html;
  }

  function qualityText(q) {
    if (!q) return DASH;
    var map = {
      "sold_n=0": "no sold transactions",
      "no_official_listings": "no official listings",
      "no_official_rentals": "no official rents",
      "no_new_card_anchor": "no new-card anchor",
      "income_assumptions=to-be-calibrated": "income parameters to be calibrated",
      "cost_age_fraction=to-be-calibrated": "cost remaining-value factor to be calibrated",
      "carried_forward": "stale / carried forward",
      "equal_weight_of_four_nvidia_models": "equal weight of the four NVIDIA models",
      "mi300x_excluded_from_composite": "MI300X excluded from the composite (separate sub-index)",
      "sea_excluded_from_composite": "SEA basket excluded from the composite (separate sub-index)",
      "not_in_nvidia_composite": "not in the NVIDIA composite",
      "not_mixed_with_mi300x": "not mixed with the MI300X sub-index",
      "official_P=R=1": "official SEA valuation uses P=R=1",
      "sea_regional_basket=SG_MY_ID_VN": "regional basket: Singapore, Malaysia, Indonesia, Vietnam",
      "equal_weight_of_sea_model_navs": "equal weight of SEA model NAVs",
      "h200_included_in_sea_basket_only": "H200 is in the SEA basket only, not in the NVIDIA composite",
      "china_excluded": "China is not included",
      "thailand_excluded": "Thailand is not included",
      "installed_base_weights=to-be-calibrated": "installed-base weights to be calibrated",
      "stale": "stale / carried forward"
    };
    return q.split(";").map(function (t) { return map[t] || t; }).join("; ");
  }

  function renderBreakdown(L) {
    var head = ["Model", "Indicative NAV", "Market", "n", "Income", "Rent median /GPU-hr", "n", "Cost", "New-card anchor", "n", "Quality flags"];
    var num = [false, true, true, true, true, true, true, true, true, true, false];
    function modelRow(k, m, labelPrefix) {
      var ins = m.insufficient_sample || {};
      var sub = SUB_KEYS.indexOf(k) >= 0;
      function leg(name, v, d) {
        if (ins[name]) return smallHTML(m[name + "_n"]);
        if (sub && name === "market" && m.market_note && !isNum(v)) return "<span class='skip'>Insufficient samples (n=0)</span>";
        return usd(v, d) + (sub && name === "income" && isNum(v) && d == null ? " <span class='badge calib'>parameters to be calibrated</span>" : "");
      }
      var navCell = (m.nav_hidden ? "<span class='skip'>Hidden</span>" : usd(m.nav_indicative_usd)) + staleBadge(m);
      return [esc((labelPrefix || "") + (m.label || k)), navCell,
        leg("market", m.market_usd), int(m.market_n), leg("income", m.income_usd),
        leg("income", m.rental_median_usd_per_hour, 4), int(m.income_n),
        leg("cost", m.cost_usd), leg("cost", m.new_card_usd), int(m.cost_n), esc(qualityText(m.quality_flag))];
    }
    var rows = [];
    MODEL_KEYS.concat(subKeys(L)).forEach(function (k) {
      var m = (L.models || {})[k] || {};
      rows.push(modelRow(k, m, ""));
      if (k === "SEA") {
        var members = m.sea_members || {};
        (m.sea_member_keys || Object.keys(members)).forEach(function (mk) {
          if (members[mk]) rows.push(modelRow(mk, members[mk], "SEA · "));
        });
      }
    });
    $("breakdown").innerHTML = "<thead><tr>" + head.map(function (h, i) { return "<th" + (num[i] ? " class='num'" : "") + ">" + h + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.map(function (r) {
        return "<tr>" + r.map(function (c, i) { return "<td" + (num[i] ? " class='num'" : "") + ">" + c + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody>";
  }

  function renderSmallSampleNote(L) {
    var r = L.small_sample_rule;
    if (!r) return;
    $("small-sample").innerHTML = "Small-sample rule (n&lt;" + int(r.min_n) + "): " + esc(r.text);
  }

  function renderChart(H) {
    var dates = (H && H.dates) || [];
    var keys = ["COMPOSITE"].concat(MODEL_KEYS).concat(SUB_KEYS.filter(function (k) { return !!(H.series || {})[k]; }));
    var series = keys.map(function (k) {
      var s = (H.series || {})[k] || { points: [] };
      var byDate = {};
      (s.points || []).forEach(function (p) { byDate[p.asof_date_pt] = p; });
      return {
        key: k, label: s.label || k,
        values: dates.map(function (d) { var p = byDate[d]; var v = p && p.nav_indicative_usd; return isNum(v) ? v : null; }),
        stale: dates.map(function (d) { return isDodExcluded(byDate[d]); })
      };
    });
    var all = [];
    series.forEach(function (s) { s.values.forEach(function (v) { if (isNum(v)) all.push(v); }); });
    if (!dates.length || !all.length) { $("chart").innerHTML = "<p class='note'>No history yet</p>"; return; }
    var W = 1100, Hh = 340, pl = 70, pr = 20, pt = 16, pb = 40;
    var max = Math.ceil(Math.max.apply(null, all) / 5000) * 5000 || 5000;
    var min = 0;
    function x(i) { return dates.length === 1 ? pl + (W - pl - pr) / 2 : pl + i * (W - pl - pr) / (dates.length - 1); }
    function y(v) { return pt + (Hh - pt - pb) * (1 - (v - min) / (max - min)); }
    var svg = "<svg viewBox='0 0 " + W + " " + Hh + "' role='img' aria-label='NAV history chart'>";
    for (var g = 0; g <= 5; g++) {
      var gv = min + (max - min) * g / 5;
      svg += "<line x1='" + pl + "' x2='" + (W - pr) + "' y1='" + y(gv) + "' y2='" + y(gv) + "' stroke='#e3e6ec'/>" +
        "<text x='" + (pl - 8) + "' y='" + (y(gv) + 4) + "' font-size='12' text-anchor='end' fill='#5d6676'>$" + Math.round(gv).toLocaleString("en-US") + "</text>";
    }
    var step = Math.max(1, Math.ceil(dates.length / 10));
    dates.forEach(function (d, i) {
      if (i % step === 0 || i === dates.length - 1)
        svg += "<text x='" + x(i) + "' y='" + (Hh - 14) + "' font-size='12' text-anchor='middle' fill='#5d6676'>" + esc(d) + "</text>";
    });
    series.forEach(function (s) {
      var col = COLORS[s.key] || "#888", seg = [], paths = [];
      s.values.forEach(function (v, i) {
        if (isNum(v)) seg.push(x(i) + "," + y(v)); else if (seg.length) { paths.push(seg); seg = []; }
      });
      if (seg.length) paths.push(seg);
      paths.forEach(function (p) {
        if (p.length > 1) svg += "<polyline fill='none' stroke='" + col + "' stroke-width='" + (s.key === "COMPOSITE" ? 3 : 2) + "'" + (SUB_KEYS.indexOf(s.key) >= 0 ? " stroke-dasharray='6 4'" : "") + " points='" + p.join(" ") + "'/>";
      });
      s.values.forEach(function (v, i) {
        if (isNum(v)) {
          var stalePt = s.stale && s.stale[i];
          var title = esc(s.label) + " " + esc(dates[i]) + ": " + usd(v) + (stalePt ? " (stale / carried forward)" : "");
          if (stalePt) svg += "<circle cx='" + x(i) + "' cy='" + y(v) + "' r='5' fill='#fff' stroke='" + col + "' stroke-width='2'><title>" + title + "</title></circle>";
          else svg += "<circle cx='" + x(i) + "' cy='" + y(v) + "' r='4' fill='" + col + "'><title>" + title + "</title></circle>";
        }
      });
    });
    svg += "</svg>";
    $("chart").innerHTML = svg;
    $("legend").innerHTML = series.map(function (s) {
      var last = null;
      for (var i = s.values.length - 1; i >= 0; i--) if (isNum(s.values[i])) { last = s.values[i]; break; }
      return "<span style='--c:" + (COLORS[s.key] || "#888") + "'>" + esc(s.label) + " (latest " + usd(last) + ")</span>";
    }).join("") + "<span class='note' style='--c:transparent'>" + dates.length + " day(s) · missing or hidden points are not interpolated · hollow markers are stale / carried forward</span>";
  }

  function renderAssumptions(L) {
    var a = L.assumptions || {}, inc = a.income || {}, cost = a.cost || {}, mkt = a.market || {}, comp = a.composite || {};
    $("assumptions").innerHTML =
      "<p><strong>" + esc(a.disclaimer || "All parameters below are uncalibrated placeholders.") + "</strong> <span class='en'>(status: " + esc(a.status || DASH) + ")</span></p><ul>" +
      "<li>Income approach (DCF): remaining life " + int(inc.remaining_life_years) + " yrs · utilization " + pct(inc.utilization) +
      " · opex " + pct(inc.opex_ratio) + " of gross rent · discount rate " + pct(inc.discount_rate_annual) +
      " · terminal value " + (isNum(inc.terminal_value) ? String(inc.terminal_value) : DASH) + " · " + int(inc.hours_per_year) + " h/yr</li>" +
      "<li>Cost approach: new-card anchor × remaining-value factor " + (isNum(cost.unknown_age_remaining_fraction) ? cost.unknown_age_remaining_fraction : DASH) +
      " (scenario anchor life " + int(cost.book_life_years_anchor) + " yrs). " + esc(cost.new_price_source || "") + "</li>" +
      "<li>Market approach: " + esc(mkt.listing_rule || DASH) + "</li>" +
      "<li>Composite: " + esc(comp.rule || DASH) + "</li></ul>";
  }

  function renderHealth(L) {
    var h = L.source_health || [];
    var ok = h.filter(function (s) { return s.ok; }).length;
    var sk = h.filter(function (s) { return s.skipped; }).length;
    $("health-caption").innerHTML = "This run: " + ok + " ok, " + (h.length - ok - sk) + " failed, " + sk +
      " skipped (licence pending). A failing source does not stop the others. No access block was bypassed.";
    var roleMap = { licence_restricted: "licence-restricted", cross_check_only: "cross-check only (weight 0)", collected: "collected" };
    $("health").innerHTML = "<thead><tr><th>Source</th><th>Status</th><th class='num'>HTTP</th><th class='num'>Obs</th><th>Role</th><th>Note</th></tr></thead><tbody>" +
      h.map(function (s) {
        var st = s.skipped ? "<span class='skip'>skipped</span>" : s.ok ? "<span class='ok'>ok</span>" : "<span class='bad'>failed</span>";
        return "<tr><td>" + esc(s.source_id) + "</td><td>" + st + "</td><td class='num'>" + int(s.http_status) + "</td><td class='num'>" + int(s.observation_count) +
          "</td><td>" + esc(roleMap[s.role] || s.role || DASH) + (s.observation_only ? " (observation only; not used in the official calculation)" : "") +
          "</td><td>" + esc(s.error || DASH) + "</td></tr>";
      }).join("") + "</tbody>";
  }

  function renderLicensing(L) {
    var lic = L.licensing || {};
    var ex = (lic.excluded_from_index || []).map(function (e) { return "<li><code>" + esc(e.source_id) + "</code>: " + esc(e.reason) + "</li>"; }).join("");
    var cc = (lic.cross_check_only_not_published || []).map(function (e) { return "<li><code>" + esc(e.source_id) + "</code>: " + esc(e.reason) + "</li>"; }).join("");
    $("licensing").innerHTML = "<p>" + esc(lic.note || "") + "</p>" +
      (ex ? "<p><strong>Excluded until licensed:</strong></p><ul>" + ex + "</ul>" : "") +
      (cc ? "<p><strong>Cross-check only; raw values not published:</strong></p><ul>" + cc + "</ul>" : "");
  }

  function isHttpUrl(u) { return /^https?:\/\//i.test(String(u || "")); }

  function newsItemHTML(it) {
    var title = esc(it.title || DASH);
    var src = esc(it.source || "");
    var date = esc(it.date_pt || "");
    var meta = [src, date ? date + " PT" : ""].filter(Boolean).join(" · ");
    var headline = isHttpUrl(it.url)
      ? "<a href='" + esc(it.url) + "' target='_blank' rel='noopener noreferrer'>" + title + "</a>"
      : title;
    return "<li>" + headline + (meta ? " <span class='news-meta'>" + meta + "</span>" : "") + "</li>";
  }

  function isSafeInternalUrl(u) {
    var s = String(u || "").trim();
    // Same-site relative paths only: no scheme, no protocol-relative URL, no "..".
    return !!(s && !/^[a-z][a-z0-9+.-]*:/i.test(s) && s.indexOf("//") === -1 && s.indexOf("..") === -1);
  }

  function commentaryItemHTML(it) {
    var title = esc(it.title || DASH);
    var author = esc(it.author || "");
    var date = esc(it.date_pt || "");
    var meta = [author, date ? date + " PT" : ""].filter(Boolean).join(" · ");
    var url = String(it.url || "").trim();
    var headline = title;
    if (isHttpUrl(url)) {
      headline = "<a href='" + esc(url) + "' target='_blank' rel='noopener noreferrer'>" + title + "</a>";
    } else if (isSafeInternalUrl(url)) {
      headline = "<a href='" + esc(url) + "'>" + title + "</a>";
    }
    return "<li>" + headline + (meta ? " <span class='news-meta'>" + meta + "</span>" : "") + "</li>";
  }

  function showNewsSection() {
    var sec = $("news-section");
    if (sec) sec.hidden = false;
  }

  function renderNews(N) {
    var el = $("news"), sec = $("news-section"), newsCol = $("news-col-news");
    if (!el || !sec) return;
    var items = (N && N.items) || [];
    if (!items.length) {
      if (newsCol) newsCol.hidden = true;
      showNewsSection();
      return;
    }
    el.innerHTML = items.map(newsItemHTML).join("");
    if (newsCol) newsCol.hidden = false;
    var cols = sec.querySelector(".news-columns");
    if (cols) cols.classList.remove("single");
    showNewsSection();
  }

  function renderCommentary(C) {
    var el = $("commentary"), empty = $("commentary-empty"), commCol = $("news-col-commentary");
    var items = (C && C.items) || (Array.isArray(C) ? C : []) || [];
    if (commCol) commCol.hidden = false;
    if (el) {
      if (items.length) {
        el.innerHTML = items.map(commentaryItemHTML).join("");
        el.hidden = false;
        if (empty) empty.hidden = true;
      } else {
        el.innerHTML = "";
        el.hidden = true;
        if (empty) empty.hidden = false;
      }
    }
    showNewsSection();
  }

  Promise.all([getJSON("data/latest.json"), getJSON("data/history.json")]).then(function (r) {
    var L = r[0], H = r[1];
    renderProps(L); renderMetrics(L, H); renderSubindices(L, H); renderBreakdown(L); renderSmallSampleNote(L); renderChart(H);
    renderAssumptions(L); renderHealth(L); renderLicensing(L);
    document.body.setAttribute("data-rendered", "1");
  }).catch(function (e) {
    var el = $("error"); el.hidden = false;
    el.textContent = "Failed to load data: " + e.message;
  });

  // Headlines and team commentary are optional: a missing file must not
  // block the dashboard. The commentary column stays visible when empty.
  getJSON("data/news.json").then(renderNews).catch(function () {
    var newsCol = $("news-col-news"); if (newsCol) newsCol.hidden = true;
    showNewsSection();
  });
  getJSON("data/commentary.json").then(renderCommentary).catch(function () {
    renderCommentary({ items: [] });
  });
})();
