from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import yfinance as yf
import ccxt
import pandas as pd
import pandas_ta as ta
import uuid
from datetime import datetime

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- HYBRID MARKET ENGINE ---
exchange = ccxt.binance() # For Crypto

class PaperAccount:
    def __init__(self, initial_balance=100000):
        self.cash_balance = initial_balance
        self.positions = []   
        self.history = []
        self.last_trade_times = {} 

    def execute_trade(self, signal, price, time, strategy, symbol):
        # Cooldown: Don't buy same symbol twice in same minute
        if symbol in self.last_trade_times and self.last_trade_times[symbol] == time:
            return "WAITING"

        # OPEN LONG
        if "BUY" in signal and self.cash_balance > 1000:
            cost = self.cash_balance # All-in for demo
            qty = cost / price
            
            position = {
                "id": str(uuid.uuid4())[:8],
                "time": time,
                "symbol": symbol,
                "strategy": strategy,
                "entry_price": price,
                "size": qty,
                "cost": cost
            }
            self.positions.append(position)
            self.cash_balance = 0 
            self.last_trade_times[symbol] = time 
            return "OPENED LONG"

        # AUTO-CLOSE (Strategy Sell)
        elif "SELL" in signal:
            # Find open position for this symbol
            for i, pos in enumerate(self.positions):
                if pos['symbol'] == symbol:
                    self.close_position(pos['id'], price, time, "Auto-Sell Signal")
                    self.last_trade_times[symbol] = time
                    return "CLOSED LONG"
            
        return "HOLD"

    def close_position(self, trade_id, current_price, time, reason):
        # Find the trade by ID
        pos_index = next((i for i, item in enumerate(self.positions) if item["id"] == trade_id), -1)
        
        if pos_index != -1:
            pos = self.positions.pop(pos_index)
            exit_value = pos['size'] * current_price
            profit = exit_value - pos['cost']
            self.cash_balance += exit_value
            
            closed_trade = {
                "id": pos['id'],
                "close_time": time,
                "symbol": pos['symbol'],
                "strategy": pos['strategy'],
                "exit_reason": reason,
                "entry_price": pos['entry_price'],
                "exit_price": current_price,
                "size": pos['size'],
                "profit": profit
            }
            self.history.insert(0, closed_trade)
            return True
        return False

    def get_portfolio_status(self, current_price, current_symbol):
        running_positions = []
        total_equity = self.cash_balance
        
        for pos in self.positions:
            # If the position matches current symbol, use live price. 
            # Otherwise use entry price (simplified for demo mix)
            price = current_price if pos['symbol'] == current_symbol else pos['entry_price']
            
            unrealized_pnl = (pos['size'] * price) - pos['cost']
            total_equity += (pos['size'] * price)
            
            pos_data = pos.copy()
            pos_data['current_price'] = price
            pos_data['pnl'] = unrealized_pnl
            pos_data['pnl_pct'] = (unrealized_pnl / pos['cost']) * 100
            running_positions.append(pos_data)

        return {
            "balance": self.cash_balance,
            "equity": total_equity,
            "positions": running_positions,
            "history": self.history[:20]
        }

trader = PaperAccount()

# --- MANUAL CLOSE ENDPOINT ---
@app.post("/close_trade/{trade_id}")
async def close_trade_manual(trade_id: str, price: float):
    # User clicked "Close" button
    success = trader.close_position(trade_id, price, str(datetime.now()), "Manual Close")
    return {"status": "success" if success else "failed"}

@app.get("/market_data/{market_type}/{symbol}")
async def get_market_data(market_type: str, symbol: str):
    df = pd.DataFrame()
    
    try:
        # --- DATA FETCHING ENGINE ---
        if market_type == "INDIA":
            ticker_symbol = f"{symbol}.NS" if not symbol.endswith(".NS") and not symbol.startswith("^") else symbol
            ticker = yf.Ticker(ticker_symbol)
            df = ticker.history(period="1d", interval="1m")
            if df.empty: return {"error": "Market Closed"}
            df.reset_index(inplace=True)
            df.rename(columns={"Datetime": "time", "Open": "open", "High": "high", "Low": "low", "Close": "close", "Volume": "volume"}, inplace=True)
            df['time'] = df['time'].astype(str)

        elif market_type == "BINANCE":
            clean_symbol = symbol.replace("-", "/").upper()
            bars = exchange.fetch_ohlcv(clean_symbol, timeframe='1m', limit=100)
            df = pd.DataFrame(bars, columns=['time', 'open', 'high', 'low', 'close', 'volume'])
            # Convert timestamp to string
            df['time'] = pd.to_datetime(df['time'], unit='ms').astype(str)

        # --- ROBUST PATTERN LOGIC ---
        df['sma_20'] = ta.sma(df['close'], length=20)
        df['sma_50'] = ta.sma(df['close'], length=50)
        bb = ta.bbands(df['close'], length=20, std=2)
        df = pd.concat([df, bb], axis=1)
        upper = [c for c in df.columns if c.startswith('BBU')][0]
        lower = [c for c in df.columns if c.startswith('BBL')][0]
        df = df.where(pd.notnull(df), None)

        curr = df.iloc[-1]
        prev = df.iloc[-2]
        
        signal = "NEUTRAL"
        strategy_name = ""
        
        body = abs(curr['close'] - curr['open'])
        upper_wick = curr['high'] - max(curr['close'], curr['open'])
        lower_wick = min(curr['close'], curr['open']) - curr['low']
        
        # 1. Hammer (Buy)
        if (lower_wick > 2 * body) and (upper_wick < 0.2 * body):
            signal = "BUY"; strategy_name = "Hammer Reversal"
        # 2. Shooting Star (Sell)
        elif (upper_wick > 2 * body) and (lower_wick < 0.2 * body):
            signal = "SELL"; strategy_name = "Shooting Star"
        # 3. Bullish Engulfing
        elif (prev['close'] < prev['open']) and (curr['close'] > curr['open']) and (curr['close'] > prev['open']):
            signal = "BUY"; strategy_name = "Bullish Engulfing"
        # 4. Bearish Engulfing
        elif (prev['close'] > prev['open']) and (curr['close'] < curr['open']) and (curr['close'] < prev['open']):
            signal = "SELL"; strategy_name = "Bearish Engulfing"
        # 5. Golden Cross
        elif (prev['sma_20'] < prev['sma_50']) and (curr['sma_20'] > curr['sma_50']):
            signal = "BUY"; strategy_name = "Golden Cross"
        # 6. Death Cross
        elif (prev['sma_20'] > prev['sma_50']) and (curr['sma_20'] < curr['sma_50']):
            signal = "SELL"; strategy_name = "Death Cross"
        # 7. Bollinger Bounce
        elif curr['close'] < curr[lower]:
            signal = "BUY"; strategy_name = "Bollinger Oversold"
        # 8. Bollinger Reject
        elif curr['close'] > curr[upper]:
            signal = "SELL"; strategy_name = "Bollinger Overbought"

        # Execute Auto-Trades
        trader.execute_trade(signal, curr['close'], curr['time'], strategy_name, symbol)
        
        portfolio = trader.get_portfolio_status(curr['close'], symbol)

        return {
            "symbol": symbol,
            "market": market_type,
            "price": curr['close'],
            "signal": signal,
            "strategy": strategy_name if strategy_name else "Scanning...",
            "portfolio": portfolio,
            "chart_data": df[['time', 'open', 'high', 'low', 'close', 'sma_20', upper, lower]].tail(50).to_dict(orient='records')
        }

    except Exception as e:
        print(e)
        return {"error": str(e)}