"""
GlanzeeView - Stock Market Analysis Tool
Built by Abhinav R for the CA project

Stack: Flask + yfinance + Pandas + scikit-learn + Gemini AI
Note: Keep your .env file private. Never push it to GitHub.
"""

import os
import json
import warnings

import numpy as np
import pandas as pd
import requests as req

from datetime import datetime, timedelta
from dotenv import load_dotenv
from flask import Flask, jsonify, request, render_template
from flask_cors import CORS
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import MinMaxScaler

import yfinance as yf

warnings.filterwarnings("ignore")

# Load environment variables first thing
load_dotenv()

GEMINI_KEY = os.getenv("GEMINI_API_KEY", "")
if not GEMINI_KEY:
    print("[GlanzeeView] Heads up: GEMINI_API_KEY is missing from .env")

GEMINI_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    "gemini-2.0-flash:generateContent?key=" + GEMINI_KEY
)

app = Flask(__name__)
CORS(app)


# ── Utility functions ──────────────────────────────────────────────────────────

def clean_value(val):
    """
    Convert numpy scalars to plain Python types so JSON serialization
    doesn't blow up. Returns None for NaN/Inf floats.
    """
    if isinstance(val, np.integer):
        return int(val)
    if isinstance(val, np.floating):
        return float(val)
    if isinstance(val, float) and (np.isnan(val) or np.isinf(val)):
        return None
    return val


def dataframe_to_list(df):
    """Turn a DataFrame into a list of plain dicts — safe for JSON."""
    rows = []
    for _, row in df.iterrows():
        entry = {}
        for col in df.columns:
            v = row[col]
            # numpy scalars have .item() to get the native Python type
            if hasattr(v, "item"):
                v = v.item()
            if isinstance(v, float) and (np.isnan(v) or np.isinf(v)):
                v = None
            entry[col] = v
        rows.append(entry)
    return rows


def add_indicators(df):
    """
    Compute common technical indicators and attach them to the dataframe.
    Includes: SMA, EMA, RSI, MACD, Bollinger Bands, ATR, Volume MA.
    """
    df = df.copy()
    close = df["Close"]

    # Simple and Exponential Moving Averages
    for window in [5, 10, 20, 50, 200]:
        df[f"SMA_{window}"] = close.rolling(window).mean()
        df[f"EMA_{window}"] = close.ewm(span=window, adjust=False).mean()

    # RSI — measures momentum, 14-day is standard
    delta = close.diff()
    gain = delta.where(delta > 0, 0.0).rolling(14).mean()
    loss = (-delta.where(delta < 0, 0.0)).rolling(14).mean()
    rs = gain / loss.replace(0, np.nan)
    df["RSI"] = 100 - (100 / (1 + rs))

    # MACD — difference between two EMAs, great for trend direction
    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    df["MACD"] = ema12 - ema26
    df["MACD_Signal"] = df["MACD"].ewm(span=9, adjust=False).mean()
    df["MACD_Hist"] = df["MACD"] - df["MACD_Signal"]

    # Bollinger Bands — volatility channel around SMA 20
    sma20 = close.rolling(20).mean()
    std20 = close.rolling(20).std()
    df["BB_Upper"] = sma20 + 2 * std20
    df["BB_Lower"] = sma20 - 2 * std20
    df["BB_Mid"] = sma20

    # ATR — average true range, measures volatility
    hl = df["High"] - df["Low"]
    hc = (df["High"] - df["Close"].shift()).abs()
    lc = (df["Low"] - df["Close"].shift()).abs()
    df["ATR"] = pd.concat([hl, hc, lc], axis=1).max(axis=1).rolling(14).mean()

    # Volume moving average + daily return stats
    df["Volume_MA20"] = df["Volume"].rolling(20).mean()
    df["Daily_Return"] = close.pct_change() * 100
    df["Volatility"] = df["Daily_Return"].rolling(20).std()

    return df


def build_features(df):
    """
    Create the feature matrix we feed into ML models.
    Uses lag values, rolling stats, momentum, and volume ratio.
    """
    feat = df.copy()
    close = feat["Close"]

    # Price lags — what did the stock close at N days ago?
    for lag in [1, 2, 3, 5, 10]:
        feat[f"Lag_{lag}"] = close.shift(lag)

    # Rolling mean and std for different windows
    for w in [5, 10, 20]:
        feat[f"Roll_Mean_{w}"] = close.rolling(w).mean()
        feat[f"Roll_Std_{w}"] = close.rolling(w).std()

    # Momentum — how much did price move over N days?
    feat["Mom_5"] = close - close.shift(5)
    feat["Mom_10"] = close - close.shift(10)

    # Percent changes
    feat["Pct_1"] = close.pct_change(1)
    feat["Pct_5"] = close.pct_change(5)
    feat["Pct_10"] = close.pct_change(10)

    # Volume relative to its 20-day average
    feat["Vol_Ratio"] = feat["Volume"] / feat["Volume"].rolling(20).mean()

    return feat.dropna()


# ── Routes ─────────────────────────────────────────────────────────────────────

@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/stock/<ticker>")
def get_stock(ticker):
    """
    Fetch OHLCV data for a ticker and return it with all technical
    indicators already computed. Accepts period and interval as query params.
    """
    period = request.args.get("period", "1y")
    interval = request.args.get("interval", "1d")

    try:
        stock = yf.Ticker(ticker.upper())
        df = stock.history(period=period, interval=interval)

        if df.empty:
            return jsonify({"error": f"No data found for {ticker}"}), 404

        df.index = df.index.tz_localize(None)
        df = add_indicators(df)
        df.reset_index(inplace=True)
        df["Date"] = df["Date"].dt.strftime("%Y-%m-%d")

        # Drop columns that aren't useful on the frontend
        cols_to_drop = [c for c in ["Dividends", "Stock Splits", "Capital Gains"] if c in df.columns]
        df.drop(columns=cols_to_drop, inplace=True)

        # Pull company info
        info = stock.info
        bio = info.get("longBusinessSummary", "")
        meta = {
            "name": info.get("longName", ticker.upper()),
            "sector": info.get("sector", "N/A"),
            "industry": info.get("industry", "N/A"),
            "marketCap": clean_value(info.get("marketCap")),
            "peRatio": clean_value(info.get("trailingPE")),
            "dividendYield": clean_value(info.get("dividendYield")),
            "beta": clean_value(info.get("beta")),
            "fiftyTwoWeekHigh": clean_value(info.get("fiftyTwoWeekHigh")),
            "fiftyTwoWeekLow": clean_value(info.get("fiftyTwoWeekLow")),
            "avgVolume": clean_value(info.get("averageVolume")),
            "description": bio[:400] + "..." if bio else "",
        }

        return jsonify({
            "ticker": ticker.upper(),
            "meta": meta,
            "data": dataframe_to_list(df),
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/predict/<ticker>")
def predict_stock(ticker):
    """
    Train Linear Regression, Random Forest, and Gradient Boosting on 2 years
    of historical data, then project the next N days of closing prices.
    The best model (by R²) is used for the forward forecast.
    """
    days = int(request.args.get("days", 30))

    try:
        stock = yf.Ticker(ticker.upper())
        df = stock.history(period="2y", interval="1d")

        if df.empty:
            return jsonify({"error": f"No data for {ticker}"}), 404

        df.index = df.index.tz_localize(None)
        df = add_indicators(df)
        feat_df = build_features(df)

        # Exclude raw price columns — we only want engineered features
        skip_cols = {"Open", "High", "Low", "Close", "Volume", "Dividends", "Stock Splits", "Capital Gains"}
        feature_cols = [c for c in feat_df.columns if c not in skip_cols]
        target = "Close"

        X = feat_df[feature_cols].values
        y = feat_df[target].values
        dates = feat_df.index

        # Scale everything to [0, 1] — helps all models converge better
        scaler_X = MinMaxScaler()
        scaler_y = MinMaxScaler()
        X_scaled = scaler_X.fit_transform(X)
        y_scaled = scaler_y.fit_transform(y.reshape(-1, 1)).ravel()

        X_train, X_test, y_train, y_test = train_test_split(
            X_scaled, y_scaled, test_size=0.2, shuffle=False
        )

        models = {
            "Linear Regression": LinearRegression(),
            "Random Forest": RandomForestRegressor(n_estimators=100, random_state=42),
            "Gradient Boosting": GradientBoostingRegressor(n_estimators=100, random_state=42),
        }

        results = {}
        metrics = {}

        for name, model in models.items():
            model.fit(X_train, y_train)
            preds_scaled = model.predict(X_test)
            preds = scaler_y.inverse_transform(preds_scaled.reshape(-1, 1)).ravel()
            actual = scaler_y.inverse_transform(y_test.reshape(-1, 1)).ravel()

            mae = float(mean_absolute_error(actual, preds))
            r2 = float(r2_score(actual, preds))
            accuracy = max(0.0, float(1 - mae / np.mean(actual))) * 100

            metrics[name] = {
                "MAE": round(mae, 4),
                "R2": round(r2, 4),
                "Accuracy": round(accuracy, 2),
            }
            results[name] = preds.tolist()

        # Use the best model (highest R²) for the future forecast
        best_name = max(metrics, key=lambda n: metrics[n]["R2"])
        best_model = models[best_name]

        # Roll the last known row forward day-by-day
        row = X_scaled[-1].reshape(1, -1).copy()
        future_preds = []
        for _ in range(days):
            p_scaled = best_model.predict(row)[0]
            price = float(scaler_y.inverse_transform([[p_scaled]])[0][0])
            future_preds.append(round(price, 4))
            row[0][0] = p_scaled  # update lag-1 feature

        # Build date axis for the forecast window
        last_date = dates[-1]
        future_dates = (
            pd.bdate_range(start=last_date + timedelta(days=1), periods=days)
            .strftime("%Y-%m-%d")
            .tolist()
        )

        # Last 60 days of actuals to show as context on the chart
        recent = feat_df.tail(60)
        hist_dates = recent.index.strftime("%Y-%m-%d").tolist()
        hist_close = recent["Close"].round(4).tolist()

        test_dates = dates[len(X_train):].strftime("%Y-%m-%d").tolist()

        return jsonify({
            "ticker": ticker.upper(),
            "best_model": best_name,
            "metrics": metrics,
            "future_dates": future_dates,
            "future_prices": future_preds,
            "hist_dates": hist_dates,
            "hist_close": hist_close,
            "test_dates": test_dates,
            "model_results": {k: [round(v, 4) for v in vals] for k, vals in results.items()},
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/compare")
def compare_stocks():
    """
    Compare up to 6 tickers side by side, normalised to a base of 100
    so you can see relative performance regardless of absolute price.
    """
    raw = request.args.get("tickers", "AAPL,MSFT,GOOGL")
    tickers = [t.strip().upper() for t in raw.split(",")][:6]

    data = {}
    shared_dates = None

    for t in tickers:
        try:
            df = yf.Ticker(t).history(period="1y", interval="1d")
            if df.empty:
                continue
            df.index = df.index.tz_localize(None)
            dates = df.index.strftime("%Y-%m-%d").tolist()
            normalised = (df["Close"] / df["Close"].iloc[0] * 100).round(4).tolist()
            raw_close = [round(float(v), 4) for v in df["Close"].tolist()]
            total_change = round(float((df["Close"].iloc[-1] / df["Close"].iloc[0] - 1) * 100), 2)

            data[t] = {
                "dates": dates,
                "normalised": normalised,
                "raw": raw_close,
                "change": total_change,
            }
            if shared_dates is None:
                shared_dates = dates

        except Exception:
            continue

    return jsonify({
        "tickers": list(data.keys()),
        "data": data,
        "dates": shared_dates or [],
    })


@app.route("/api/market_overview")
def market_overview():
    """
    Quick snapshot of key markets — Indian indices, US markets,
    Forex pairs, Crypto, and Commodities.
    """
    watchlist = {
        # Indian
        "NIFTY 50": "^NSEI",
        "SENSEX": "^BSESN",
        # US / Global
        "S&P 500": "^GSPC",
        "NASDAQ": "^IXIC",
        "DOW": "^DJI",
        "VIX": "^VIX",
        # Forex
        "USD/INR": "INR=X",
        "EUR/USD": "EURUSD=X",
        # Crypto
        "Bitcoin": "BTC-USD",
        "Ethereum": "ETH-USD",
        # Commodities
        "Gold": "GC=F",
        "Oil (WTI)": "CL=F",
    }

    snapshot = {}
    for label, symbol in watchlist.items():
        try:
            df = yf.Ticker(symbol).history(period="5d", interval="1d")
            if len(df) < 2:
                continue
            last = float(df["Close"].iloc[-1])
            prev = float(df["Close"].iloc[-2])
            change = round(last - prev, 4)
            pct = round((change / prev) * 100, 2)
            snapshot[label] = {
                "price": round(last, 4),
                "change": change,
                "pct_change": pct,
                "symbol": symbol,
            }
        except Exception:
            continue

    return jsonify(snapshot)


@app.route("/api/news/<ticker>")
def get_news(ticker):
    """Pull the latest news headlines for a given ticker from yfinance."""
    try:
        stock = yf.Ticker(ticker.upper())
        raw_news = stock.news or []
        articles = []

        for item in raw_news[:10]:
            content = item.get("content", {})
            articles.append({
                "title": content.get("title", "No title"),
                "publisher": content.get("provider", {}).get("displayName", ""),
                "link": content.get("canonicalUrl", {}).get("url", "#"),
                "published": content.get("pubDate", ""),
            })

        return jsonify({"ticker": ticker.upper(), "news": articles})

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/chat", methods=["POST"])
def ai_chat():
    """
    Proxy chat messages to Gemini. We inject a finance-focused system prompt
    and pass along the last few turns so the AI has context.
    """
    body = request.get_json(force=True)
    history = body.get("history", [])
    user_msg = body.get("message", "").strip()
    context = body.get("context", "")

    if not user_msg:
        return jsonify({"error": "Message can't be empty"}), 400

    system_prompt = (
        "You are StockVision AI, an expert financial analyst. "
        "You know Indian markets well (NSE/BSE, NIFTY, SENSEX), along with global equities, "
        "Forex (especially INR pairs), and cryptocurrency. "
        "Keep answers concise and data-driven. Use ₹ for Indian prices. "
        "Always mention risk disclaimers where it makes sense. "
        + (f"User context: {context}" if context else "")
    )

    # Build the conversation payload — include last 3 exchanges for memory
    past_turns = [
        {"role": h["role"], "parts": [{"text": h["text"]}]}
        for h in history[-6:]
    ]

    payload = {
        "contents": [
            {"role": "user", "parts": [{"text": system_prompt}]},
            *past_turns,
            {"role": "user", "parts": [{"text": user_msg}]},
        ],
        "generationConfig": {
            "temperature": 0.7,
            "maxOutputTokens": 800,
        },
    }

    try:
        resp = req.post(GEMINI_URL, json=payload, timeout=20)
        data = resp.json()
        reply = (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "Sorry, I couldn't generate a response.")
        )
        return jsonify({"reply": reply})

    except Exception as e:
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    import io
    import sys

    # Fix encoding on Windows terminals
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

    debug_mode = os.getenv("FLASK_DEBUG", "True").lower() == "true"
    port = int(os.getenv("FLASK_PORT", 5000))

    print(f"GlanzeeView by Abhinav R — http://127.0.0.1:{port}")
    app.run(debug=debug_mode, port=port)
