"""Train the six numerical parts of the five-session ensemble. Run ensemble_data.cjs first."""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from torch import nn
from xgboost import XGBClassifier, XGBRegressor

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from src.models.gnn.gnn_model import MarketGraphGNN

FRONT = ROOT / "frontend-next"
CACHE = FRONT / "node_modules/.cache/ensemble"
CUTOFF = "2025-06-30"
torch.set_num_threads(2)
torch.manual_seed(42)


def series(ticker):
    return pd.Series(dict(json.loads((CACHE / (ticker + ".json")).read_text()))).sort_index().loc[:CUTOFF]


def signals(c):
    r = np.log(c).diff()
    return pd.concat([r * 50, r.rolling(5).sum() * 20, r.rolling(20).sum() * 10,
                      r.rolling(20).std(ddof=0) * 50,
                      (c / c.rolling(20).mean() - 1) * 20], axis=1).clip(-5, 5)


def training_set():
    seq, graphs, edges, returns, risks = [], [], [], [], []
    peers = [series("SPY"), series("QQQ")]
    for ticker in ["AAPL", "NVDA", "MSFT", "JPM", "XOM", "GOOGL", "AMZN", "META",
                   "TSLA", "TCS.NS", "RELIANCE.NS", "^NSEI", "BTC-USD", "ETH-USD"]:
        c = series(ticker)
        x = signals(c).values
        r = np.log(c).diff().values
        # Never concatenate tickers before computing sequence windows or labels.
        for i in range(39, len(c)-5):
            seq.append(x[i-11:i+1])
            returns.append(c.iloc[i+5] / c.iloc[i] - 1)
            risks.append(np.std(r[i+1:i+6]) * np.sqrt(252))
        if ticker.endswith((".NS", "-USD")) or ticker.startswith("^"):
            continue
        panel = pd.concat([c, *peers], axis=1).dropna()
        X = np.stack([signals(panel.iloc[:, j]).values for j in range(3)], axis=1)
        R = np.log(panel).diff().values
        for i in range(39, len(panel)-5):
            corr = np.abs(np.corrcoef(R[i-19:i+1].T))
            corr[corr < .3] = 0
            edges.append(corr / corr.sum(axis=1, keepdims=True))
            graphs.append((X[i], panel.iloc[i+5, 0] / panel.iloc[i, 0] - 1))
    return (np.array(seq, dtype=np.float32), np.array(returns), np.array(risks),
            np.stack([g[0] for g in graphs]), np.array(edges), np.array([g[1] for g in graphs]))


class Recurrent(nn.Module):
    def __init__(self):
        super().__init__()
        self.cell = nn.LSTM(5, 12, batch_first=True)
        self.head = nn.Linear(12, 2)

    def forward(self, x):
        return self.head(self.cell(x)[0][:, -1])


class Attention(nn.Module):
    def __init__(self):
        super().__init__()
        self.embed = nn.Linear(5, 12)
        self.pos = nn.Parameter(torch.randn(12, 12) * .05)
        self.block = nn.TransformerEncoderLayer(12, 2, dim_feedforward=20, dropout=0, batch_first=True)
        self.head = nn.Linear(12, 2)

    def forward(self, x):
        return self.head(self.block(self.embed(x) + self.pos)[:, -1])


def fit(model, arrays, labels):
    args = [torch.tensor(a, dtype=torch.float32) for a in arrays]
    y = torch.tensor(labels, dtype=torch.long)
    opt = torch.optim.AdamW(model.parameters(), lr=.003)
    for _ in range(6):
        for idx in torch.randperm(len(y)).split(128):
            logits = model(*(a[idx] for a in args))
            if isinstance(logits, tuple):
                logits = logits[0][:, 0]
            loss = nn.functional.cross_entropy(logits, y[idx])
            opt.zero_grad()
            loss.backward()
            opt.step()
    model.eval()
    return {k: v.tolist() for k, v in model.state_dict().items()}


def tree(n):
    if "leaf" in n:
        return n["leaf"]
    children = {c["nodeid"]: c for c in n["children"]}
    return [int(n["split"][1:]), n["split_condition"], tree(children[n["yes"]]), tree(children[n["no"]])]


def dump(model):
    return [tree(json.loads(t)) for t in model.get_booster().get_dump(dump_format="json")]


def regimes(r):
    return np.where(r > .01, 1, np.where(r < -.01, 2, 0))


if __name__ == "__main__":
    seq, r, risks, graph, adj, gr = training_set()
    print(len(seq), "sequences,", len(graph), "graphs", flush=True)
    X = seq[:, -1]
    kwargs = dict(n_estimators=48, max_depth=3, learning_rate=.06, base_score=.5, n_jobs=2, random_state=42)
    regime = XGBClassifier(**kwargs).fit(X, regimes(r))
    direction = XGBClassifier(**kwargs).fit(X, r > 0)
    volatility = XGBRegressor(**kwargs).fit(X, risks)
    lstm, transformer, gnn = Recurrent(), Attention(), MarketGraphGNN(5, 12, 8)
    weights = dict(cutoff=CUTOFF, samples=len(seq), graphs=len(graph),
                   regime=dump(regime), direction=dump(direction), volatility=dump(volatility),
                   lstm=fit(lstm, [seq], r > 0), transformer=fit(transformer, [seq], r > 0),
                   graph=fit(gnn, [graph, adj], regimes(gr)))
    (FRONT / "lib/ensembleWeights.json").write_text(json.dumps(weights, separators=(",", ":"), allow_nan=False))
    with torch.no_grad():
        s = torch.tensor(seq[:1])
        g = gnn(torch.Tensor(graph[:1]), torch.Tensor(adj[:1]))[0]
        fixture = dict(seq=seq[0].tolist(), graph=graph[0].tolist(), adj=adj[0].tolist(),
                       regime=regime.predict_proba(X[:1])[0].tolist(),
                       direction=float(direction.predict_proba(X[:1])[0, 1]),
                       volatility=float(volatility.predict(X[:1])[0]),
                       lstm=lstm(s).softmax(-1)[0, 1].item(), transformer=transformer(s).softmax(-1)[0, 1].item(),
                       gnn=g.softmax(-1)[0, 0].tolist())
    (FRONT / "tests/ensembleFixture.json").write_text(json.dumps(fixture, indent=2))
