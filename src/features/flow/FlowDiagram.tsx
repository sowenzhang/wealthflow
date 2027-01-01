import { useId, type ReactNode } from 'react';
import type { FlowLink, FlowTotals } from '../../domain/flow';
import { formatCash } from '../../domain/money';

const WIDTH = 820;
const POOL_HEIGHT = 240;
const MIN_SLOT = 34;
const GAP = 8;
const TOP = 30;
const LEFT_BAR = 200;
const POOL_LEFT = 390;
const POOL_RIGHT = 430;
const RIGHT_BAR = 610;
const BAR = 8;

const shorten = (text: string) => text.length > 26 ? `${text.slice(0, 25)}…` : text;

function layout(links: readonly FlowLink[], total: number) {
  let outer = TOP;
  let pool = 0;
  return links.map((link) => {
    const height = Math.max(1.5, link.cents / total * POOL_HEIGHT);
    const node = { link, height, outerY: outer, poolY: pool };
    outer += Math.max(height, MIN_SLOT) + GAP;
    pool += link.cents / total * POOL_HEIGHT;
    return node;
  });
}

function band(fromX: number, fromY: number, toX: number, toY: number, height: number) {
  const middle = (fromX + toX) / 2;
  return `M${fromX} ${fromY} C${middle} ${fromY} ${middle} ${toY} ${toX} ${toY} V${toY + height} ` +
    `C${middle} ${toY + height} ${middle} ${fromY + height} ${fromX} ${fromY + height} Z`;
}

/**
 * A proportional sources → pool → uses diagram with an equivalent table. The table carries every
 * number and the keyboard drill-down; the drawing is a visual summary and is hidden on narrow screens.
 */
export function FlowDiagram({ flow, title, summary, note, selectedId, onSelect, onToggleOther, otherExpanded, detail }: {
  flow: FlowTotals;
  title: string;
  summary: string;
  note?: string;
  selectedId?: string;
  onSelect: (link: FlowLink) => void;
  onToggleOther?: () => void;
  otherExpanded?: boolean;
  /** Drill-down panel shown beside the table on wide screens and below it on narrow ones. */
  detail?: ReactNode;
}) {
  const id = useId();
  const drawable = flow.totalCents > 0;
  const sources = drawable ? layout(flow.sources, flow.totalCents) : [];
  const uses = drawable ? layout(flow.uses, flow.totalCents) : [];
  const outerBottom = Math.max(0, ...[...sources, ...uses].map((node) => node.outerY + Math.max(node.height, MIN_SLOT)));
  const height = Math.max(POOL_HEIGHT + TOP * 2, outerBottom + TOP);
  const poolTop = (height - POOL_HEIGHT) / 2;
  const className = (link: FlowLink) => `flow-band kind-${link.kind}${selectedId === link.id ? ' selected' : ''}${selectedId && selectedId !== link.id ? ' muted' : ''}`;
  const share = (link: FlowLink) => `${(link.cents / flow.totalCents * 100).toFixed(1)}%`;
  const row = (link: FlowLink, nested = false) => <tr key={`${link.side}-${link.id}`} className={`kind-${link.kind}${nested ? ' flow-member' : ''}${selectedId === link.id ? ' selected' : ''}`}>
    <th scope="row"><div className="flow-item">
      <button type="button" className="text-button" aria-pressed={selectedId === link.id} onClick={() => onSelect(link)}>{link.label}</button>
      {link.kind === 'other' && onToggleOther && <button type="button" className="text-button flow-expand" aria-expanded={Boolean(otherExpanded)} onClick={onToggleOther}>
        {otherExpanded ? 'Hide categories' : `List ${link.members?.length ?? 0} categories`}
      </button>}
    </div></th>
    <td>{formatCash(link.cents)}</td>
    <td>{nested ? 'in Other' : share(link)}</td>
  </tr>;

  return <figure className="flow-diagram" aria-labelledby={`${id}-title`}>
    <figcaption id={`${id}-title`} className="flow-caption">{title}</figcaption>
    {note && <p className="field-help flow-note">{note}</p>}
    {drawable ? <>
      <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={`${summary} Exact amounts and drill-down are in the table below.`}>
        <text x={LEFT_BAR + BAR} y={16} textAnchor="end" className="flow-column">Sources</text>
        <text x={RIGHT_BAR} y={16} className="flow-column">Uses</text>
        <rect x={POOL_LEFT} y={poolTop} width={POOL_RIGHT - POOL_LEFT} height={POOL_HEIGHT} className="flow-pool" />
        {sources.map(({ link, height: size, outerY, poolY }) => <g key={`s-${link.id}`} className={className(link)} onClick={() => onSelect(link)}>
          <title>{`${link.label}: ${formatCash(link.cents)}`}</title>
          <rect x={LEFT_BAR} y={outerY} width={BAR} height={size} />
          <path d={band(LEFT_BAR + BAR, outerY, POOL_LEFT, poolTop + poolY, size)} />
          <text x={LEFT_BAR - 8} y={outerY + 13} textAnchor="end">{shorten(link.label)}</text>
          <text x={LEFT_BAR - 8} y={outerY + 29} textAnchor="end" className="flow-amount">{formatCash(link.cents)}</text>
        </g>)}
        {uses.map(({ link, height: size, outerY, poolY }) => <g key={`u-${link.id}`} className={className(link)} onClick={() => onSelect(link)}>
          <title>{`${link.label}: ${formatCash(link.cents)}`}</title>
          <path d={band(POOL_RIGHT, poolTop + poolY, RIGHT_BAR, outerY, size)} />
          <rect x={RIGHT_BAR} y={outerY} width={BAR} height={size} />
          <text x={RIGHT_BAR + BAR + 8} y={outerY + 13}>{shorten(link.label)}</text>
          <text x={RIGHT_BAR + BAR + 8} y={outerY + 29} className="flow-amount">{formatCash(link.cents)}</text>
        </g>)}
      </svg>
      <p className="field-help flow-narrow-note">The drawing is hidden on narrow screens. The table has the same numbers.</p>
    </> : <p className="field-help">Nothing to draw because every total is zero. The table shows the figures.</p>}
    <div className="flow-body">
    <div className="table-scroll" role="region" tabIndex={0} aria-label={`${title}: table`}>
      <table className="flow-table">
        <caption className="visually-hidden">{title}. Select an item to see the entries or calculation behind it.</caption>
        <thead><tr><th scope="col">Item</th><th scope="col">Amount</th><th scope="col">Share</th></tr></thead>
        <tbody>
          <tr className="flow-group"><th scope="colgroup" colSpan={3}>Sources</th></tr>
          {flow.sources.length ? flow.sources.map((link) => row(link)) : <tr><td colSpan={3}>None</td></tr>}
          <tr className="flow-total"><th scope="row">Total sources</th><td>{formatCash(flow.totalCents)}</td><td /></tr>
          <tr className="flow-group"><th scope="colgroup" colSpan={3}>Uses</th></tr>
          {flow.uses.length ? flow.uses.flatMap((link) => [row(link),
            ...(link.kind === 'other' && otherExpanded ? link.members?.map((member) => row(member, true)) ?? [] : [])]) : <tr><td colSpan={3}>None</td></tr>}
          <tr className="flow-total"><th scope="row">Total uses</th><td>{formatCash(flow.totalCents)}</td><td /></tr>
        </tbody>
      </table>
    </div>
    {detail}
    </div>
  </figure>;
}
