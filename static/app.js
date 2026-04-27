'use strict';

// Base API path — empty string means same origin (Flask serves both)
const API_BASE = '';

// Chart instances — kept at module level so we can destroy them before redrawing
let quickChart = null;
let analysisCharts = {};
let predChart = null;
let compareChart = null;

// Chat state
let chatHistory = [];
let chatOpen = false;

// Which ticker/period is shown in the quick chart
let activeTicker = 'AAPL';
let activePeriod = '1mo';

// Color palette for the compare chart
const CHART_COLORS = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#06b6d4'];


// ── Clock ──────────────────────────────────────────────────────────────────────

function updateClock() {
  document.getElementById('clock').textContent =
    new Date().toLocaleTimeString('en-US', { hour12: false });
}
setInterval(updateClock, 1000);
updateClock();


// ── Tab navigation ─────────────────────────────────────────────────────────────

const TAB_META = {
  dashboard: { title: 'Market Dashboard',  sub: 'Indian & global markets, Forex, Crypto — live' },
  analysis:  { title: 'Stock Analysis',    sub: 'Deep dive into technicals & fundamentals' },
  predict:   { title: 'ML Prediction',     sub: 'AI-powered price forecasting' },
  compare:   { title: 'Compare Stocks',    sub: 'Side-by-side normalised performance' },
  news:      { title: 'News Feed',         sub: 'Latest market headlines' },
};

function showTab(name) {
  document.querySelectorAll('.tab-section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('tab-' + name).classList.add('active');
  document.getElementById('nav-' + name).classList.add('active');
  document.getElementById('page-title').textContent    = TAB_META[name].title;
  document.getElementById('page-subtitle').textContent = TAB_META[name].sub;
}

function quickSearch() {
  const val = document.getElementById('quick-search').value.trim().toUpperCase();
  if (!val) return;
  document.getElementById('a-ticker').value = val;
  showTab('analysis');
  runAnalysis();
}

document.getElementById('quick-search').addEventListener('keydown', e => {
  if (e.key === 'Enter') quickSearch();
});


// ── Small helpers ──────────────────────────────────────────────────────────────

// Format big numbers nicely — market caps, volumes, etc.
function formatNum(n, decimals = 2) {
  if (n == null) return '—';
  if (Math.abs(n) >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
  if (Math.abs(n) >= 1e9)  return '$' + (n / 1e9).toFixed(2) + 'B';
  if (Math.abs(n) >= 1e6)  return '$' + (n / 1e6).toFixed(2) + 'M';
  return n.toFixed(decimals);
}

function safeDestroy(chart) {
  if (chart) {
    try { chart.destroy(); } catch (_) {}
  }
}

// Simple gradient fill for line charts — fades from color to transparent
function buildGradient(ctx, color) {
  const grad = ctx.createLinearGradient(0, 0, 0, 300);
  grad.addColorStop(0, color + '55');
  grad.addColorStop(1, color + '00');
  return grad;
}

// Shared Chart.js options used across all charts
function baseChartOptions(scaleOverrides = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 600 },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#0d1526',
        titleColor: '#94a3b8',
        bodyColor: '#f0f4ff',
        borderColor: 'rgba(59,130,246,.2)',
        borderWidth: 1,
      },
    },
    scales: {
      x: {
        ticks: { color: '#4b5a72', maxTicksLimit: 8, font: { size: 10 } },
        grid:  { color: 'rgba(255,255,255,.04)' },
      },
      y: {
        ticks: { color: '#4b5a72', font: { size: 10 } },
        grid:  { color: 'rgba(255,255,255,.04)' },
      },
      ...scaleOverrides,
    },
  };
}

// Figure out what color to use based on what type of asset it is
function tickerColor(ticker) {
  if (ticker.endsWith('.NS') || ticker.endsWith('.BO')) return '#f97316'; // Indian — orange
  if (ticker.includes('-USD')) return '#8b5cf6'; // Crypto — purple
  if (ticker.includes('=X'))  return '#06b6d4'; // Forex — cyan
  return '#3b82f6'; // Default — blue
}


// ── Market Overview (Dashboard) ────────────────────────────────────────────────

async function loadMarketOverview() {
  const grid = document.getElementById('market-grid');

  // Show skeletons while loading
  grid.innerHTML = Array(8).fill('<div class="market-card skeleton"></div>').join('');

  try {
    const res  = await fetch('/api/market_overview');
    const data = await res.json();
    grid.innerHTML = '';

    for (const [label, info] of Object.entries(data)) {
      const isUp = info.pct_change >= 0;
      const card = document.createElement('div');
      card.className = 'market-card';
      card.title = `Click to analyse ${info.symbol}`;
      card.style.cursor = 'pointer';
      card.innerHTML = `
        <div class="mc-label">${label}</div>
        <div class="mc-price">${info.price.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
        <div class="mc-change ${isUp ? 'pos' : 'neg'}">
          <span class="mc-arrow">${isUp ? '▲' : '▼'}</span>
          ${Math.abs(info.pct_change).toFixed(2)}%
        </div>`;
      card.onclick = () => {
        document.getElementById('a-ticker').value = info.symbol;
        showTab('analysis');
        runAnalysis();
      };
      grid.appendChild(card);
    }
  } catch (err) {
    grid.innerHTML = '<p style="color:var(--red);padding:1rem">Failed to load market data.</p>';
  }
}


// ── Quick Chart (Dashboard) ────────────────────────────────────────────────────

async function loadQuickChart(ticker, btn) {
  activeTicker = ticker;

  document.querySelectorAll('.tab-pills .pill').forEach(p => p.classList.remove('active'));
  if (btn) btn.classList.add('active');

  document.getElementById('quick-chart-title').textContent = `${ticker} — Price`;

  try {
    const res  = await fetch(`/api/stock/${ticker}?period=${activePeriod}&interval=1d`);
    const data = await res.json();
    if (data.error) return;
    drawQuickChart(data.data, ticker);
  } catch (_) {}
}

function setQuickPeriod(period, btn) {
  activePeriod = period;
  document.querySelectorAll('.period-pills .ppill').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  loadQuickChart(activeTicker, null);
}

function drawQuickChart(data, ticker) {
  const canvas = document.getElementById('quick-price-chart');
  const ctx = canvas.getContext('2d');
  safeDestroy(quickChart);

  const labels = data.map(d => d.Date);
  const closes = data.map(d => d.Close);
  const color  = tickerColor(ticker);

  quickChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Close',
        data: closes,
        borderColor: color,
        borderWidth: 2,
        backgroundColor: buildGradient(ctx, color),
        pointRadius: 0,
        tension: 0.3,
        fill: true,
      }],
    },
    options: baseChartOptions(),
  });
}


// ── Stock Analysis ─────────────────────────────────────────────────────────────

async function runAnalysis() {
  const ticker = document.getElementById('a-ticker').value.trim().toUpperCase();
  const period = document.getElementById('a-period').value;
  if (!ticker) return;

  document.getElementById('analysis-loader').style.display = 'flex';
  ['stock-info-grid', 'analysis-price-wrap', 'analysis-osc-wrap', 'analysis-vol-wrap'].forEach(id => {
    document.getElementById(id).style.display = 'none';
  });
  Object.values(analysisCharts).forEach(safeDestroy);
  analysisCharts = {};

  try {
    const res  = await fetch(`/api/stock/${ticker}?period=${period}&interval=1d`);
    const json = await res.json();
    if (json.error) { alert(json.error); return; }

    const meta = json.meta;
    document.getElementById('inf-name').textContent   = meta.name || ticker;
    document.getElementById('inf-sector').textContent = meta.sector || '—';
    document.getElementById('inf-mcap').textContent   = formatNum(meta.marketCap);
    document.getElementById('inf-pe').textContent     = meta.peRatio != null ? meta.peRatio.toFixed(2) : '—';
    document.getElementById('inf-beta').textContent   = meta.beta != null ? meta.beta.toFixed(2) : '—';
    document.getElementById('inf-hi').textContent     = meta.fiftyTwoWeekHigh != null ? '$' + meta.fiftyTwoWeekHigh.toFixed(2) : '—';
    document.getElementById('inf-lo').textContent     = meta.fiftyTwoWeekLow != null ? '$' + meta.fiftyTwoWeekLow.toFixed(2) : '—';
    document.getElementById('inf-div').textContent    = meta.dividendYield != null ? (meta.dividendYield * 100).toFixed(2) + '%' : '—';
    document.getElementById('stock-info-grid').style.display = 'grid';

    const rows   = json.data;
    const labels = rows.map(r => r.Date);
    const closes = rows.map(r => r.Close);
    const color  = tickerColor(ticker);

    const showSMA = document.getElementById('ind-sma').checked;
    const showEMA = document.getElementById('ind-ema').checked;
    const showBB  = document.getElementById('ind-bb').checked;

    // Price chart — start with just the close line, then layer indicators on top
    const priceSets = [{
      label: 'Close',
      data: closes,
      borderColor: color,
      borderWidth: 2,
      backgroundColor: buildGradient(document.getElementById('analysis-price-chart').getContext('2d'), color),
      pointRadius: 0,
      tension: 0.3,
      fill: true,
    }];

    if (showSMA) {
      priceSets.push({ label: 'SMA 20', data: rows.map(r => r.SMA_20), borderColor: '#f59e0b', borderWidth: 1.5, pointRadius: 0, tension: 0.3, fill: false });
      priceSets.push({ label: 'SMA 50', data: rows.map(r => r.SMA_50), borderColor: '#8b5cf6', borderWidth: 1.5, pointRadius: 0, tension: 0.3, fill: false });
    }
    if (showEMA) {
      priceSets.push({ label: 'EMA 20', data: rows.map(r => r.EMA_20), borderColor: '#06b6d4', borderWidth: 1.5, pointRadius: 0, tension: 0.3, fill: false });
    }
    if (showBB) {
      priceSets.push({ label: 'BB Upper', data: rows.map(r => r.BB_Upper), borderColor: 'rgba(239,68,68,.5)', borderWidth: 1, pointRadius: 0, fill: false, borderDash: [4, 4] });
      priceSets.push({ label: 'BB Lower', data: rows.map(r => r.BB_Lower), borderColor: 'rgba(239,68,68,.5)', borderWidth: 1, pointRadius: 0, fill: false, borderDash: [4, 4] });
    }

    document.getElementById('analysis-price-wrap').style.display = 'block';
    const priceCtx = document.getElementById('analysis-price-chart').getContext('2d');
    analysisCharts.price = new Chart(priceCtx, {
      type: 'line',
      data: { labels, datasets: priceSets },
      options: {
        ...baseChartOptions(),
        plugins: {
          legend: { display: true, labels: { color: '#94a3b8', font: { size: 11 } } },
          tooltip: { backgroundColor: '#0d1526', titleColor: '#94a3b8', bodyColor: '#f0f4ff', borderColor: 'rgba(59,130,246,.2)', borderWidth: 1 },
        },
      },
    });

    // RSI oscillator
    document.getElementById('analysis-osc-wrap').style.display = 'grid';
    analysisCharts.rsi = new Chart(document.getElementById('analysis-rsi-chart').getContext('2d'), {
      type: 'line',
      data: {
        labels,
        datasets: [{ label: 'RSI', data: rows.map(r => r.RSI), borderColor: '#8b5cf6', borderWidth: 1.5, pointRadius: 0, tension: 0.3, fill: false }],
      },
      options: {
        ...baseChartOptions({ y: { min: 0, max: 100, ticks: { color: '#4b5a72', font: { size: 10 } }, grid: { color: 'rgba(255,255,255,.04)' } } }),
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: '#0d1526', titleColor: '#94a3b8', bodyColor: '#f0f4ff', borderColor: 'rgba(59,130,246,.2)', borderWidth: 1 },
          annotation: {
            annotations: {
              overbought: { type: 'line', yMin: 70, yMax: 70, borderColor: 'rgba(239,68,68,.5)', borderWidth: 1, borderDash: [4, 4] },
              oversold:   { type: 'line', yMin: 30, yMax: 30, borderColor: 'rgba(16,185,129,.5)',  borderWidth: 1, borderDash: [4, 4] },
            },
          },
        },
      },
    });

    // MACD — bar + two lines
    analysisCharts.macd = new Chart(document.getElementById('analysis-macd-chart').getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'MACD',   data: rows.map(r => r.MACD),        borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,.2)', type: 'line', borderWidth: 1.5, pointRadius: 0 },
          { label: 'Signal', data: rows.map(r => r.MACD_Signal),  borderColor: '#f59e0b', backgroundColor: 'transparent',          type: 'line', borderWidth: 1.5, pointRadius: 0 },
          { label: 'Hist',   data: rows.map(r => r.MACD_Hist),    backgroundColor: rows.map(r => (r.MACD_Hist || 0) >= 0 ? 'rgba(16,185,129,.5)' : 'rgba(239,68,68,.5)') },
        ],
      },
      options: { ...baseChartOptions(), plugins: { legend: { display: false }, tooltip: { backgroundColor: '#0d1526', titleColor: '#94a3b8', bodyColor: '#f0f4ff', borderColor: 'rgba(59,130,246,.2)', borderWidth: 1 } } },
    });

    // Volume bars — green for up days, red for down days
    document.getElementById('analysis-vol-wrap').style.display = 'block';
    analysisCharts.vol = new Chart(document.getElementById('analysis-vol-chart').getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Volume',
          data: rows.map(r => r.Volume),
          backgroundColor: rows.map(r => r.Close >= r.Open ? 'rgba(16,185,129,.5)' : 'rgba(239,68,68,.5)'),
        }],
      },
      options: { ...baseChartOptions(), plugins: { legend: { display: false }, tooltip: { backgroundColor: '#0d1526', titleColor: '#94a3b8', bodyColor: '#f0f4ff', borderColor: 'rgba(59,130,246,.2)', borderWidth: 1 } } },
    });

  } catch (err) {
    alert('Error: ' + err.message);
  } finally {
    document.getElementById('analysis-loader').style.display = 'none';
  }
}


// ── ML Prediction ──────────────────────────────────────────────────────────────

async function runPrediction() {
  const ticker = document.getElementById('p-ticker').value.trim().toUpperCase();
  const days   = document.getElementById('p-days').value;
  if (!ticker) return;

  document.getElementById('predict-loader').style.display = 'flex';
  document.getElementById('metrics-wrap').style.display = 'none';
  safeDestroy(predChart);
  predChart = null;

  try {
    const res  = await fetch(`/api/predict/${ticker}?days=${days}`);
    const data = await res.json();
    if (data.error) { alert(data.error); return; }

    // Render model metric cards
    const grid = document.getElementById('metrics-grid');
    grid.innerHTML = '';
    for (const [name, m] of Object.entries(data.metrics)) {
      grid.innerHTML += `
        <div class="metric-card">
          <div class="metric-name">${name}</div>
          <div class="metric-acc">${m.Accuracy.toFixed(1)}%</div>
          <div class="metric-row"><span class="label">MAE</span><span class="val">${m.MAE}</span></div>
          <div class="metric-row"><span class="label">R²</span><span class="val">${m.R2}</span></div>
        </div>`;
    }

    // Stitch historical actuals + future forecast into one line each
    document.getElementById('pred-chart-title').textContent =
      `${ticker} — ${days}-Day Forecast (Best: ${data.best_model})`;

    const allLabels = [...data.hist_dates, ...data.future_dates];
    const histLine  = [...data.hist_close, ...Array(data.future_dates.length).fill(null)];
    const predLine  = [...Array(data.hist_dates.length).fill(null), ...data.future_prices];

    const ctx = document.getElementById('pred-chart').getContext('2d');
    predChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: allLabels,
        datasets: [
          { label: 'Historical',              data: histLine, borderColor: '#3b82f6', borderWidth: 2,   pointRadius: 0, tension: 0.3, fill: false },
          { label: `${data.best_model} Forecast`, data: predLine, borderColor: '#10b981', borderWidth: 2.5, pointRadius: 0, tension: 0.3, fill: false, borderDash: [6, 3] },
        ],
      },
      options: {
        ...baseChartOptions(),
        plugins: {
          legend: { display: true, labels: { color: '#94a3b8', font: { size: 11 } } },
          tooltip: { backgroundColor: '#0d1526', titleColor: '#94a3b8', bodyColor: '#f0f4ff', borderColor: 'rgba(59,130,246,.2)', borderWidth: 1 },
        },
      },
    });

    // Show the summary banner at the bottom
    const lastActual   = data.hist_close[data.hist_close.length - 1];
    const lastForecast = data.future_prices[data.future_prices.length - 1];
    const delta = ((lastForecast - lastActual) / lastActual * 100).toFixed(2);
    const up = delta >= 0;

    document.getElementById('best-model-banner').innerHTML =
      `🏆 <b>${data.best_model}</b> is top performer &nbsp;|&nbsp; ` +
      `${days}-day forecast: <b style="color:${up ? 'var(--green)' : 'var(--red)'}">${up ? '▲' : '▼'} ${Math.abs(delta)}%</b> from current`;

    document.getElementById('metrics-wrap').style.display = 'block';

  } catch (err) {
    alert('Error: ' + err.message);
  } finally {
    document.getElementById('predict-loader').style.display = 'none';
  }
}


// ── Compare ────────────────────────────────────────────────────────────────────

async function runCompare() {
  const input = document.getElementById('cmp-tickers').value;
  if (!input) return;

  document.getElementById('compare-loader').style.display = 'flex';
  document.getElementById('compare-wrap').style.display = 'none';
  safeDestroy(compareChart);
  compareChart = null;

  try {
    const res  = await fetch(`/api/compare?tickers=${encodeURIComponent(input)}`);
    const data = await res.json();

    // Sort the leaderboard by total return descending
    const sorted = data.tickers.slice().sort((a, b) => data.data[b].change - data.data[a].change);
    document.getElementById('compare-leader').innerHTML = sorted.map(t => `
      <div class="leader-card">
        <div class="leader-ticker">${t}</div>
        <div class="leader-chg ${data.data[t].change >= 0 ? 'pos' : 'neg'}">
          ${data.data[t].change >= 0 ? '+' : ''}${data.data[t].change}%
        </div>
      </div>`).join('');

    compareChart = new Chart(document.getElementById('compare-chart').getContext('2d'), {
      type: 'line',
      data: {
        labels: data.dates,
        datasets: data.tickers.map((t, i) => ({
          label: t,
          data: data.data[t].normalised,
          borderColor: CHART_COLORS[i % CHART_COLORS.length],
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.3,
          fill: false,
        })),
      },
      options: {
        ...baseChartOptions(),
        plugins: {
          legend: { display: true, labels: { color: '#94a3b8', font: { size: 11 } } },
          tooltip: { backgroundColor: '#0d1526', titleColor: '#94a3b8', bodyColor: '#f0f4ff', borderColor: 'rgba(59,130,246,.2)', borderWidth: 1 },
        },
      },
    });

    document.getElementById('compare-wrap').style.display = 'block';

  } catch (err) {
    alert('Error: ' + err.message);
  } finally {
    document.getElementById('compare-loader').style.display = 'none';
  }
}


// ── News ───────────────────────────────────────────────────────────────────────

async function loadNews() {
  const ticker = document.getElementById('n-ticker').value.trim().toUpperCase();
  if (!ticker) return;

  document.getElementById('news-loader').style.display = 'flex';
  document.getElementById('news-grid').innerHTML = '';

  try {
    const res  = await fetch(`/api/news/${ticker}`);
    const data = await res.json();

    if (data.error || !data.news.length) {
      document.getElementById('news-grid').innerHTML =
        '<p style="color:var(--text-2);padding:1rem">No news found.</p>';
      return;
    }

    document.getElementById('news-grid').innerHTML = data.news.map(article => `
      <div class="news-card" onclick="window.open('${article.link}', '_blank')">
        <div class="news-title">${article.title}</div>
        <div class="news-meta">
          <span class="news-pub">${article.publisher}</span>
          <span>${article.published ? new Date(article.published).toLocaleDateString() : ''}</span>
        </div>
      </div>`).join('');

  } catch (err) {
    document.getElementById('news-grid').innerHTML =
      '<p style="color:var(--red)">Failed to load news.</p>';
  } finally {
    document.getElementById('news-loader').style.display = 'none';
  }
}


// ── Gemini AI Chat ─────────────────────────────────────────────────────────────

function toggleChat() {
  chatOpen = !chatOpen;
  document.getElementById('chat-panel').classList.toggle('open', chatOpen);
  if (chatOpen) setTimeout(() => document.getElementById('chat-input').focus(), 200);
}

function clearChat() {
  chatHistory = [];
  document.getElementById('chat-messages').innerHTML =
    '<div class="chat-msg ai"><div class="msg-bubble">Chat cleared! Ask me anything about stocks, Forex, or Crypto.</div></div>';
  document.getElementById('chat-suggestions').style.display = 'flex';
}

function sendSuggestion(btn) {
  document.getElementById('chat-input').value = btn.textContent;
  document.getElementById('chat-suggestions').style.display = 'none';
  sendChat();
}

function appendMessage(role, html) {
  const box = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.innerHTML = `<div class="msg-bubble">${html}</div>`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
  return div;
}

// Sanitise user input before putting it in the DOM
function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Convert basic Markdown to HTML for AI replies
function formatMarkdown(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.*?)\*/g, '<i>$1</i>')
    .replace(/\n\n/g, '<br><br>')
    .replace(/\n/g, '<br>');
}

async function sendChat() {
  const input = document.getElementById('chat-input');
  const sendBtn = document.getElementById('chat-send-btn');
  const message = input.value.trim();
  if (!message) return;

  input.value = '';
  sendBtn.disabled = true;
  document.getElementById('chat-suggestions').style.display = 'none';

  appendMessage('user', escapeHtml(message));

  // Show typing indicator while we wait for the response
  const typingEl = appendMessage('ai', '<span class="msg-typing"><span></span><span></span><span></span></span>');

  const context = `Active ticker: ${document.getElementById('a-ticker').value || 'none'}.`;
  chatHistory.push({ role: 'user', text: message });

  try {
    const res  = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history: chatHistory.slice(-6), context }),
    });
    const data = await res.json();
    const reply = data.reply || data.error || 'Sorry, no response.';
    typingEl.querySelector('.msg-bubble').innerHTML = formatMarkdown(reply);
    chatHistory.push({ role: 'model', text: reply });

  } catch (_) {
    typingEl.querySelector('.msg-bubble').innerHTML = '⚠️ Connection error. Please try again.';
  } finally {
    sendBtn.disabled = false;
    input.focus();
    document.getElementById('chat-messages').scrollTop = 9999;
  }
}


// ── Boot ───────────────────────────────────────────────────────────────────────

// Load the dashboard data right away when the page opens
loadMarketOverview();
loadQuickChart('AAPL', document.querySelector('.tab-pills .pill'));
