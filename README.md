# 📈 StockVision — Finance Dashboard with ML Prediction

> A full-stack financial analytics platform built with Flask, yfinance, scikit-learn, and Gemini AI.  
> Built by **Abhinav R** as a CA Project.

---

## 🖥️ Screenshots

### 📊 Market Dashboard — Live global prices + quick charts
![Market Dashboard](screenshots/dashboard.png)

### 📈 Stock Analysis — Technical indicators (SMA, EMA, Bollinger Bands, RSI, MACD)
![Stock Analysis](screenshots/stock_analysis.png)

### 🤖 ML Prediction — 3-model ensemble with 30-day price forecast
![ML Prediction](screenshots/ml_prediction.png)

### 📰 News Feed — Latest market headlines per ticker
![News Feed](screenshots/news_feed.png)

---

## ✨ Features

| Feature | Description |
|---|---|
| 🌍 **Global Market Overview** | Live prices for NIFTY 50, SENSEX, S&P 500, NASDAQ, DOW, VIX, Gold, Oil, Bitcoin, Ethereum, EUR/USD, USD/INR |
| 📊 **Stock Analysis** | Full OHLCV chart with SMA, EMA, RSI, MACD, Bollinger Bands, ATR indicators |
| 🤖 **ML Price Prediction** | 3-model ensemble (Linear Regression, Random Forest, Gradient Boosting) with future price forecast |
| 📰 **News Feed** | Latest financial news per ticker via yfinance |
| ⚖️ **Stock Comparison** | Normalised performance chart for up to 6 tickers side by side |
| 💬 **AI Assistant** | Gemini-powered chatbot with Indian market expertise (NSE/BSE, INR pairs) |
| 📱 **Responsive UI** | Dark-themed, mobile-friendly dashboard with real-time clock |

---

## 🛠️ Tech Stack

- **Backend** — Python 3, Flask, Flask-CORS
- **Market Data** — yfinance
- **Machine Learning** — scikit-learn (LinearRegression, RandomForestRegressor, GradientBoostingRegressor)
- **Data Processing** — Pandas, NumPy
- **AI** — Google Gemini 2.0 Flash API
- **Frontend** — Vanilla HTML/CSS/JavaScript, Chart.js
- **Environment** — python-dotenv

---

## 🚀 Getting Started

### 1. Clone the repo
```bash
git clone https://github.com/abhinavrenjithg-sys/Finance-Dashboard-with-prediction-.git
cd Finance-Dashboard-with-prediction-
```

### 2. Install dependencies
```bash
pip install flask flask-cors yfinance pandas numpy scikit-learn python-dotenv requests
```

### 3. Set up your API key
```bash
cp .env.example .env
```
Open `.env` and add your [Gemini API key](https://aistudio.google.com/app/apikey):
```
GEMINI_API_KEY=your_key_here
```

### 4. Run the app
```bash
python app.py
```
Visit → **http://127.0.0.1:5000**

---

## 📂 Project Structure

```
├── app.py                  # Flask backend — routes, ML logic, API proxy
├── templates/
│   └── index.html          # Main dashboard UI
├── static/
│   ├── app.js              # Frontend JS — charts, API calls, AI chat
│   └── style.css           # Dark theme styling
├── screenshots/
│   └── dashboard.png       # App preview screenshot
├── .env.example            # API key template (safe to share)
├── .env                    # Your real keys — NEVER commit this!
└── .gitignore
```

---

## 🧠 ML Prediction — How It Works

1. **Data** — 2 years of daily OHLCV fetched via yfinance
2. **Feature Engineering** — Price lags (1–10 days), rolling means/stds, momentum, volume ratio, and all technical indicators
3. **Models Trained** — Linear Regression, Random Forest (100 trees), Gradient Boosting (100 estimators)
4. **Selection** — Best model by R² score is used for the forward forecast
5. **Output** — Future price predictions plotted over the next N days (default: 30)

---

## 📊 Technical Indicators Computed

- **SMA & EMA** — 5, 10, 20, 50, 200 day windows
- **RSI** — 14-day momentum oscillator
- **MACD** — 12/26 EMA crossover with 9-day signal line
- **Bollinger Bands** — ±2σ around 20-day SMA
- **ATR** — 14-day average true range (volatility)
- **Volume MA** — 20-day volume moving average

---

## ⚠️ Disclaimer

This tool is built for **educational purposes** as a CA project. It does **not** constitute financial advice. Always do your own research before making investment decisions.

---

## 👨‍💻 Author

**Abhinav R**  
[GitHub](https://github.com/abhinavrenjithg-sys) · abhinavrenjithg@gmail.com
