import type {FinanceReceipt} from './data';
import {Pill,Stat,money,short,when} from './primitives';

export default function ReceiptCard({receipt:r}:{receipt:FinanceReceipt}){return <div className="receipt">
  <div className="rowflex between">
  <div className="wordmark">curewindow.</div>
  <Pill kind="ink">Persisted receipt</Pill>
  </div>
  <div className="divider"/>
  <div className="eyebrow">Finance receipt / {short(r.id)}</div>
  <div className="metric">{money(r.pence)}</div>
  <small>Authorized service credit · not a payment</small>
  <div className="divider"/>
  <Stat label="Case">{short(r.case_id)}</Stat>
  <Stat label="Revision">{r.revision}</Stat>
  <Stat label="Pinned rule">{short(r.rule)}</Stat>
  <Stat label="Cutoff">{when(r.cutoff)}</Stat>
  <Stat label="Evidence snapshot">{r.evidence.length} verified records</Stat>
  <Stat label="Supersedes">{r.supersedes?short(r.supersedes):'First receipt'}</Stat>
  <div className="divider"/>
  <p className="muted">Receipt {r.id}</p>
  </div>;}
