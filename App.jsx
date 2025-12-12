import React, { useState, useEffect } from 'react';
import axios from 'axios';
import ReactApexChart from 'react-apexcharts';
import { ToastContainer, toast } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';

function App() {
  const [data, setData] = useState(null);
  const [marketType, setMarketType] = useState("INDIA");
  const [symbol, setSymbol] = useState("RELIANCE");
  const [activeTab, setActiveTab] = useState("running");
  
  // MANUAL TRADE STATE
  const [manualQty, setManualQty] = useState(1.0);

  useEffect(() => {
    if (marketType === "INDIA") setSymbol("RELIANCE"); else setSymbol("BTC-USDT");
    setData(null);
  }, [marketType]);

  const fetchData = async () => {
    try {
      const response = await axios.get(`http://127.0.0.1:8000/market_data/${marketType}/${symbol}`);
      if (!response.data.error) {
        setData(response.data);
        if (response.data.portfolio.alerts?.length > 0) {
            response.data.portfolio.alerts.forEach(alert => toast.info(alert));
        }
      }
    } catch (error) { console.error(error); }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 2000);
    return () => clearInterval(interval);
  }, [symbol, marketType]);

  // --- MANUAL TRADE LOGIC ---
  const handleManualTrade = async (side) => {
    if (!data) return;

    // 1. SMART ALERT: Check if User contradicts AI
    if (side === "BUY" && data.signal.includes("SELL")) {
        const confirm = window.confirm(`⚠️ WARNING: AI Signal is SELL! \n\nDo you really want to BUY against the trend?`);
        if (!confirm) return; // User cancelled
    }
    if (side === "SELL" && data.signal.includes("BUY")) {
        const confirm = window.confirm(`⚠️ WARNING: AI Signal is BUY! \n\nDo you really want to SELL against the trend?`);
        if (!confirm) return;
    }

    // 2. Execute Trade
    try {
        const res = await axios.post(`http://127.0.0.1:8000/manual_trade?symbol=${symbol}&side=${side}&qty=${manualQty}&price=${data.price}`);
        if (res.data.status === "success") {
            toast.success(`${side} Order Placed!`);
            fetchData();
        } else {
            toast.error(res.data.message);
        }
    } catch (e) { toast.error("Trade Failed"); }
  };

  const handleCloseTrade = async (tradeId) => {
    try {
      await axios.post(`http://127.0.0.1:8000/close_trade/${tradeId}?price=${data.price}`);
      toast.warn("Order Closed");
      fetchData();
    } catch (e) { toast.error("Failed to close"); }
  };

  if (!data) return <div style={{background:"#121212", color:"white", height:"100vh", display:"flex", justifyContent:"center", alignItems:"center"}}><h3>🚀 Loading Engine...</h3></div>;

  // Recommendations
  const safeLot = (data.portfolio.balance * 0.05) / data.price; // 5% Risk
  const maxLot = data.portfolio.balance / data.price; // 100% Risk

  const chartOptions = {
    chart: { type: 'candlestick', height: 400, background: '#1e1e1e', toolbar: { show: false } },
    title: { text: `${symbol} (${marketType})`, style: { color: '#fff' } },
    xaxis: { type: 'datetime', labels: { style: { colors: '#888' } } },
    yaxis: { tooltip: { enabled: true }, labels: { style: { colors: '#888' } } },
    grid: { borderColor: '#333' },
    theme: { mode: 'dark' },
    plotOptions: { candlestick: { colors: { upward: '#00E396', downward: '#FF4560' } } }
  };
  const series = [{ data: data.chart_data.map(d => ({ x: new Date(d.time).getTime(), y: [d.open, d.high, d.low, d.close] })) }];

  return (
    <div style={{ backgroundColor: "#121212", minHeight: "100vh", color: "#e0e0e0", fontFamily: "Arial", padding: "20px" }}>
      <ToastContainer position="top-right" theme="dark" />
      
      {/* HEADER */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", borderBottom: "1px solid #333", paddingBottom: "15px" }}>
        <div style={{ display: "flex", gap: "10px" }}>
            <button onClick={() => setMarketType("INDIA")} style={{ padding: "8px 20px", borderRadius: "20px", border:"none", cursor:"pointer", background: marketType === "INDIA" ? "#00E396" : "#333", color: "#fff" }}>🇮🇳 INDIA</button>
            <button onClick={() => setMarketType("BINANCE")} style={{ padding: "8px 20px", borderRadius: "20px", border:"none", cursor:"pointer", background: marketType === "BINANCE" ? "#F0B90B" : "#333", color: marketType === "BINANCE" ? "#000" : "#fff" }}>₿ CRYPTO</button>
        </div>
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)} style={{ padding: "8px", background: "#333", color: "white", border: "1px solid #555" }}>
          {marketType === "INDIA" ? <><option value="RELIANCE">Reliance</option><option value="TCS">TCS</option><option value="^NSEI">Nifty 50</option></> : <><option value="BTC-USDT">Bitcoin</option><option value="ETH-USDT">Ethereum</option></>}
        </select>
        <div style={{ textAlign: "right" }}>
            <h2 style={{ margin: 0 }}>{marketType === "INDIA" ? "₹" : "$"}{data.portfolio.equity.toLocaleString()}</h2>
            <small style={{ color: "#888" }}>Cash: {data.portfolio.balance.toLocaleString()}</small>
        </div>
      </div>

      <div style={{ display: "flex", gap: "20px", height: "450px", marginBottom: "30px" }}>
        {/* CHART */}
        <div style={{ flex: 3, background: "#1e1e1e", borderRadius: "8px", padding: "10px", border: "1px solid #333" }}>
            <ReactApexChart options={chartOptions} series={series} type="candlestick" height="100%" />
        </div>

        {/* MANUAL TRADING DECK */}
        <div style={{ flex: 1, background: "#252525", borderRadius: "8px", padding: "20px", border: "1px solid #333", display:"flex", flexDirection:"column" }}>
            <h3 style={{margin:"0 0 15px 0", color:"#aaa"}}>Manual Execution</h3>
            
            <div style={{marginBottom:"20px"}}>
                <label style={{display:"block", color:"#888", marginBottom:"5px"}}>Current Price</label>
                <h1 style={{margin:0, color:"#fff"}}>{data.price.toFixed(2)}</h1>
            </div>

            <div style={{marginBottom:"20px"}}>
                <label style={{display:"block", color:"#888", marginBottom:"5px"}}>Lot Size (Qty)</label>
                <input 
                    type="number" 
                    value={manualQty} 
                    onChange={(e) => setManualQty(parseFloat(e.target.value))}
                    style={{width:"100%", padding:"10px", background:"#333", border:"1px solid #555", color:"white", fontSize:"1.2rem", borderRadius:"5px"}}
                />
                <div style={{display:"flex", justifyContent:"space-between", marginTop:"5px", fontSize:"0.8rem", color:"#aaa"}}>
                    <span onClick={()=>setManualQty(safeLot.toFixed(4))} style={{cursor:"pointer", textDecoration:"underline"}}>Safe: {safeLot.toFixed(4)}</span>
                    <span onClick={()=>setManualQty(maxLot.toFixed(4))} style={{cursor:"pointer", textDecoration:"underline"}}>Max: {maxLot.toFixed(4)}</span>
                </div>
            </div>

            <div style={{display:"flex", gap:"10px", marginBottom:"20px"}}>
                <button onClick={() => handleManualTrade("BUY")} style={{flex:1, padding:"15px", background:"#00E396", border:"none", borderRadius:"5px", color:"#fff", fontWeight:"bold", fontSize:"1.2rem", cursor:"pointer"}}>BUY</button>
                <button onClick={() => handleManualTrade("SELL")} style={{flex:1, padding:"15px", background:"#FF4560", border:"none", borderRadius:"5px", color:"#fff", fontWeight:"bold", fontSize:"1.2rem", cursor:"pointer"}}>SELL</button>
            </div>

            <div style={{marginTop:"auto", padding:"10px", background:"#333", borderRadius:"5px"}}>
                <small style={{color:"#888"}}>AI Recommendation:</small>
                <div style={{display:"flex", alignItems:"center", gap:"10px", marginTop:"5px"}}>
                    <h3 style={{margin:0, color: data.signal.includes("BUY")?"#00E396":data.signal.includes("SELL")?"#FF4560":"#fff"}}>{data.signal}</h3>
                </div>
            </div>
        </div>
      </div>

      {/* POSITIONS TABLE */}
      <div style={{ background: "#1e1e1e", padding: "20px", borderRadius: "8px", border: "1px solid #333" }}>
        <div style={{marginBottom:"10px"}}>
            <button onClick={()=>setActiveTab("running")} style={{marginRight:"10px", background:activeTab==="running"?"#444":"#222", color:"white", border:"none", padding:"10px", borderRadius:"5px", cursor:"pointer"}}>Running</button>
            <button onClick={()=>setActiveTab("history")} style={{background:activeTab==="history"?"#444":"#222", color:"white", border:"none", padding:"10px", borderRadius:"5px", cursor:"pointer"}}>History</button>
        </div>
        <table style={{ width: "100%", textAlign: "left", color: "#ddd" }}>
            <thead><tr style={{ color: "#888" }}><th>Time</th><th>Symbol</th><th>Strategy</th><th>Size</th><th>PnL</th><th>Action</th></tr></thead>
            <tbody>
                {activeTab === "running" ? data.portfolio.positions.map(p => (
                    <tr key={p.id} style={{borderTop:"1px solid #333"}}>
                        <td style={{padding:"10px"}}>{new Date(p.time).toLocaleTimeString()}</td><td>{p.symbol}</td>
                        <td style={{color:"#FEB019"}}>{p.strategy}</td><td>{p.size.toFixed(4)}</td>
                        <td style={{color: p.pnl>=0?"#00E396":"#FF4560"}}>{p.pnl.toFixed(2)}</td>
                        <td><button onClick={()=>handleCloseTrade(p.id)} style={{background:"#FF4560", border:"none", color:"white", padding:"5px", borderRadius:"3px", cursor:"pointer"}}>Close</button></td>
                    </tr>
                )) : data.portfolio.history.map(t => (
                    <tr key={t.id} style={{borderTop:"1px solid #333"}}>
                        <td style={{padding:"10px"}}>{new Date(t.close_time).toLocaleTimeString()}</td><td>{t.symbol}</td>
                        <td>{t.strategy}</td><td>{t.size.toFixed(4)}</td>
                        <td style={{color: t.profit>=0?"#00E396":"#FF4560"}}>{t.profit.toFixed(2)}</td><td>CLOSED</td>
                    </tr>
                ))}
            </tbody>
        </table>
      </div>
    </div>
  );
}
export default App;