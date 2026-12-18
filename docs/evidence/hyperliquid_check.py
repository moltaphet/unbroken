import json,subprocess,time
def q(b):
    o=subprocess.run(["curl","-sS","-m","20","-X","POST","-H","content-type: application/json","--data",json.dumps(b),"https://api.hyperliquid.xyz/info"],capture_output=True,text=True).stdout
    return json.loads(o)
# public HLP vault and its public child vaults
HLP="0xdfc24b077bc1425ad1dea75bcb6f8158e10df303"
d=q({"type":"vaultDetails","vaultAddress":HLP})
kids=(d.get("relationship",{}).get("data") or {}).get("childAddresses",[])
print("child vaults:",len(kids))
for a in kids:
    s=q({"type":"clearinghouseState","user":a}); m=s["marginSummary"]; P=[x["position"] for x in s["assetPositions"]]
    if not P: print(a[:8],"flat"); continue
    av,raw=float(m["accountValue"]),float(m["totalRawUsd"])
    signed=sum((1 if float(p["szi"])>0 else -1)*float(p["positionValue"]) for p in P)
    upnl=sum(float(p["unrealizedPnl"]) for p in P)
    # entry-cost version = what accountValue would be if open PnL were excluded
    print(a[:8],f"positions {len(P):3}  accountValue {av:15.2f}  raw+marked {raw+signed:15.2f}  diff {av-raw-signed:9.4f}   open PnL {upnl:12.2f}  user echoed: {a in json.dumps(s)}")
    time.sleep(.3)
print("abstraction of HLP:",json.dumps(q({"type":"userAbstraction","user":HLP}))[:120])
p=q({"type":"portfolio","user":HLP}); w=dict(p)
for k in ("day","month"):
    h=w[k]["accountValueHistory"]; g=[(h[i+1][0]-h[i][0])/60000 for i in range(len(h)-1)]
    print(k,"points",len(h),"gap minutes min/max",round(min(g)),round(max(g)))
l=q({"type":"userNonFundingLedgerUpdates","user":HLP,"startTime":int(time.time()*1000)-86400000})
print("ledger 24h:",len(l),"kinds",sorted({x["delta"]["type"] for x in l}))
