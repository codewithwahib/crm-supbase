'use client';

import { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Manrope, JetBrains_Mono } from 'next/font/google';
import { FiHome, FiArrowLeft, FiRotateCcw, FiSave, FiPlus, FiEye, FiPrinter, FiSearch, FiX, FiRefreshCw } from 'react-icons/fi';

const fmt = (n: number) =>
  Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ==================== SAVED LIST (view + print) ====================
type Result = { total: number; perFeet: number; perMeter: number; rows: string[][] };

type RecordData = {
  trayType: string;
  coating: string;
  gauge: string;
  values: Record<string, string>;
  tray: Result;
  cover: Result;
};

type SavedRecord = {
  id: number;
  job_name: string;
  data: RecordData;
  created_by: string | null;
  created_at: string;
};

type ToastState = {
  id: number;
  text: string;
  type: 'success' | 'error';
};

// Calls /api/cable-tray and throws the server's error message
async function api(method = 'GET', body?: unknown) {
  const res = await fetch('/api/cable-tray', {
    method,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) throw new Error(json?.error || 'Request failed');
  return json;
}

const esc = (text: unknown) =>
  String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const date = (value: string) => new Date(value).toLocaleDateString('en-GB');

// One report used for both View and Print
function reportHtml({ job_name, data, created_at, created_by }: SavedRecord) {
  const v = data.values;
  const table = (rows: unknown[][]) =>
    `<table>${rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</table>`;
  const totals = (name: string, r: { total: number; perFeet: number; perMeter: number }) =>
    `<h2>${name} Totals</h2>` +
    table([
      ['Total per Length', fmt(r.total)],
      ['Per Feet', fmt(r.perFeet)],
      ['Per Meter', fmt(r.perMeter)],
    ]);

  return `<!doctype html><html><head><meta charset="utf-8"><title>Cable Tray ${esc(job_name)}</title><style>
    @page { size: A4; margin: 12mm; }
    body { font-family: Arial, sans-serif; color: #000; margin: 0; padding: 12px; font-size: 12px; }
    h1 { font-size: 18px; margin: 0; } h2 { font-size: 13px; margin: 14px 0 4px; }
    table { width: 100%; border-collapse: collapse; }
    td { border: 1px solid #999; padding: 4px 8px; }
    td:last-child { text-align: right; font-weight: bold; }
    section { page-break-inside: avoid; }
  </style></head><body>
    <h1>A to Zee Switchgear Engineering SMC Pvt Ltd.</h1>
    <p>Cable Tray Calculation | ${esc(date(created_at))}${created_by ? ` | ${esc(created_by)}` : ''}</p>
    ${table([
      ['Job name', job_name || '—'],
      ['Tray type', data.trayType || '—'],
      ['Coating', data.coating || '—'],
      ['Length (mm)', 2440],
      ['Width (mm)', v.width],
      ['Height (mm)', v.height],
      ['Bending (mm)', 20],
      ['Gauge', data.gauge],
      ['Sheet Rate / kg', v.sheetRate],
      ['Paint Rate / Sq.Ft', data.coating === 'Galvanized Iron' ? '—' : v.paintRate || '0'],
      ['Labour (%)', v.labour || '0'],
      ['Profit (%)', v.profit || '0'],
    ])}
    <section><h2>Tray Calculation</h2>${table(data.tray.rows)}${totals('Tray', data.tray)}</section>
    <section><h2>Cover Calculation</h2>${table(data.cover.rows)}${totals('Cover', data.cover)}</section>
    <section>${totals('Tray + Cover', {
      total: data.tray.total + data.cover.total,
      perFeet: data.tray.perFeet + data.cover.perFeet,
      perMeter: data.tray.perMeter + data.cover.perMeter,
    })}</section>
  </body></html>`;
}

// Prints through a hidden frame, so no popup is needed
function printRecord(record: SavedRecord) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;';
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return;
    win.onafterprint = () => frame.remove();
    win.focus();
    win.print();
  };
  frame.srcdoc = reportHtml(record);
  document.body.appendChild(frame);
}

// hide: columns that are hidden on smaller screens, so no horizontal scroll is needed
const COLUMNS: { label: string; hide?: string }[] = [
  { label: 'S.No', hide: 'hidden sm:table-cell' },
  { label: 'Date', hide: 'hidden md:table-cell' },
  { label: 'Job Name' },
  { label: 'Type / Coating', hide: 'hidden sm:table-cell' },
  { label: 'Size (W × H)', hide: 'hidden md:table-cell' },
  { label: 'Gauge', hide: 'hidden lg:table-cell' },
  { label: 'Rates (Sheet / Paint)', hide: 'hidden xl:table-cell' },
  { label: 'Tray', hide: 'hidden lg:table-cell' },
  { label: 'Cover', hide: 'hidden lg:table-cell' },
  { label: 'Total' },
  { label: 'Actions' },
];
const cellClass = 'px-2 py-2 align-middle break-words';
const iconClass =
  'inline-flex items-center justify-center w-7 h-7 rounded-lg border border-gray-300 bg-white text-black hover:bg-gray-100 transition cursor-pointer';

const actionClass =
  'inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-300 bg-white hover:bg-gray-50 cursor-pointer';

function SavedRecords({ records, loading, search }: { records: SavedRecord[]; loading: boolean; search: string }) {
  const [viewing, setViewing] = useState<SavedRecord | null>(null);
  const shown = records.filter((r) =>
    `${r.job_name} ${r.data.trayType} ${r.data.coating}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <section>
      {shown.length ? (
        <div className="border border-gray-200 rounded-xl overflow-hidden">
          <table className="w-full divide-y divide-gray-200 text-left text-xs">
            <thead className="bg-gray-50 text-black font-semibold">
              <tr>
                {COLUMNS.map(({ label, hide }) => (
                  <th key={label} className={`${cellClass} ${hide ?? ''} ${label === 'Actions' ? 'text-center' : ''}`}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white text-black">
              {shown.map((record, index) => {
                const { data } = record;
                const paint = data.coating === 'Galvanized Iron' ? '—' : data.values.paintRate || '0';
                const cells = [
                  index + 1,
                  date(record.created_at),
                  <>
                    <span className="font-semibold">{record.job_name || '—'}</span>
                    {record.created_by && <span className="block text-gray-500">{record.created_by}</span>}
                  </>,
                  <>
                    {data.trayType || '—'}
                    <span className="block text-gray-500">{data.coating || '—'}</span>
                  </>,
                  `${data.values.width} × ${data.values.height} mm`,
                  data.gauge,
                  `${data.values.sheetRate} / ${paint}`,
                  fmt(data.tray.total),
                  fmt(data.cover.total),
                  <span key="total" className="font-semibold">{fmt(data.tray.total + data.cover.total)}</span>,
                  <div key="actions" className="flex justify-center gap-1.5">
                    <button type="button" onClick={() => setViewing(record)} className={iconClass} title="View" aria-label="View">
                      <FiEye className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => printRecord(record)} className={iconClass} title="Print" aria-label="Print">
                      <FiPrinter className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>,
                ];
                return (
                  <tr key={record.id} className="hover:bg-gray-50">
                    {cells.map((cell, i) => (
                      <td key={COLUMNS[i].label} className={`${cellClass} ${COLUMNS[i].hide ?? ''}`}>{cell}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-12 px-4 border border-gray-200 rounded-xl">
          {!loading && <img src="/no-image.png" alt="" className="w-40 h-40 object-contain mb-2" />}
          <p className="text-lg font-semibold">{loading ? 'Loading...' : 'No records found'}</p>
          {!loading && <p className="text-sm text-gray-500 mt-1">Click &quot;New Cable Tray&quot; to create one.</p>}
        </div>
      )}

      {viewing && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3" role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl w-full max-w-3xl h-[90vh] flex flex-col overflow-hidden">
            <div className="flex justify-end gap-2 p-3 border-b border-gray-200">
              <button type="button" onClick={() => printRecord(viewing)} className={actionClass}>
                <FiPrinter aria-hidden="true" /> Print
              </button>
              <button type="button" onClick={() => setViewing(null)} className={actionClass}>
                <FiX aria-hidden="true" /> Close
              </button>
            </div>
            <iframe title="Saved record" srcDoc={reportHtml(viewing)} className="flex-1 w-full" />
          </div>
        </div>
      )}
    </section>
  );
}

// ==================== CALCULATOR ====================
const manrope = Manrope({ subsets: ['latin'], weight: ['400', '500', '600', '700'] });
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500', '600', '700'] });

const labelClass = 'block text-base font-medium text-black mb-1.5';
const inputClass = `${jetbrainsMono.className} w-full bg-transparent border-0 border-b border-gray-300 px-0 py-3 text-base text-black caret-black placeholder-gray-400 focus:outline-none focus:border-black focus:ring-0 transition disabled:opacity-40 disabled:cursor-not-allowed`;
const buttonClass =
  'inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-300 bg-white text-black hover:bg-gray-50 transition cursor-pointer whitespace-nowrap';

// Blue input cells of the Excel sheet (B4:B11). Labour and Profit are entered in %.
const DEFAULTS = {
  width: '',
  height: '',
  gauge: '',
  sheetRate: '',
  paintRate: '',
  labour: '',
  profit: '',
};

// Fixed sizes (mm)
const LENGTH = 2440;
const BENDING = 20;

type FieldKey = keyof typeof DEFAULTS;

const FIELDS: { key: FieldKey; label: string }[] = [
  { key: 'width', label: 'Width (mm)' },
  { key: 'height', label: 'Height (mm)' },
  { key: 'gauge', label: 'Gauge' },
  { key: 'sheetRate', label: 'Sheet Rate / kg' },
  { key: 'paintRate', label: 'Paint Rate / Sq.Ft' },
  { key: 'labour', label: 'Labour (%)' },
  { key: 'profit', label: 'Profit (%)' },
];

const TRAY_TYPES = ['Solid Bottom', 'Perforated Type'];
const COATINGS = ['Powder Coated', 'Galvanized Iron', 'Hot Dip Galvanized'];

// Gauge number and its weight factor (kg per Sq.Ft)
const GAUGES = [
  { gauge: '12', factor: '1.834' },
  { gauge: '14', factor: '1.454' },
  { gauge: '16', factor: '1.159' },
  { gauge: '18', factor: '0.918' },
];

// Colour and effect for each coating
const COATING_STYLES: Record<string, { effect: string; colors: string[] }> = {
  'Powder Coated': { effect: 'powder', colors: ['#ffa94d', '#f76707', '#e8590c'] },
  'Galvanized Iron': { effect: 'gi', colors: ['#f8fafc', '#aab6c2', '#e9eef3'] },
  'Hot Dip Galvanized': { effect: 'hotdip', colors: ['#c3cacf', '#9ea8b0', '#cdd3d8'] },
};

// Same formulas as the Excel sheet (B12:B21). The cover has no side height.
function calculate(values: Record<FieldKey, string>, coating: string, isCover = false) {
  // Galvanized Iron needs no paint
  const noPaint = coating === 'Galvanized Iron';
  const num = (k: FieldKey) => Math.max(0, parseFloat(values[k]) || 0);
  const totalWidth = num('width') + (isCover ? 0 : 2 * num('height')) + 2 * BENDING;
  const sqft = (totalWidth * LENGTH) / 625 / 144;
  const weight = sqft * num('gauge');
  const sheetCost = weight * num('sheetRate');
  const paintCost = noPaint ? 0 : sqft * num('paintRate');
  const labour = (sheetCost + paintCost) * (num('labour') / 100);
  const profit = (sheetCost + paintCost + labour) * (num('profit') / 100);
  const total = sheetCost + paintCost + labour + profit;
  const perFeet = total / 8;
  const perMeter = perFeet * 3.28;

  const w = num('width');
  const h = num('height');
  const b = BENDING;

  return {
    total,
    perFeet,
    perMeter,
    rows: [
      ['Total sheet width (mm)', isCover ? `${w} + ${b} + ${b}` : `${w} + ${h} + ${h} + ${b} + ${b}`, fmt(totalWidth)],
      ['Square feet', `${totalWidth} × ${LENGTH} ÷ 625 ÷ 144`, fmt(sqft)],
      ['Weight (kg)', `${fmt(sqft)} × ${num('gauge')}`, fmt(weight)],
      ['Sheet cost', `${fmt(weight)} × ${num('sheetRate')}`, fmt(sheetCost)],
      ['Paint cost', noPaint ? 'No paint for Galvanized Iron' : `${fmt(sqft)} × ${num('paintRate')}`, fmt(paintCost)],
      ['Labour', `(${fmt(sheetCost)} + ${fmt(paintCost)}) × ${num('labour')}%`, fmt(labour)],
      ['Profit', `(${fmt(sheetCost)} + ${fmt(paintCost)} + ${fmt(labour)}) × ${num('profit')}%`, fmt(profit)],
    ],
  };
}

function Totals({ title, total, perFeet, perMeter }: { title: string; total: number; perFeet: number; perMeter: number }) {
  return (
    <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
      {([
        ['Total per Length', total],
        ['Per Feet', perFeet],
        ['Per Meter', perMeter],
      ] as const).map(([label, value]) => (
        <div key={label} className="rounded-2xl border border-black p-5">
          <p className="text-sm font-medium text-gray-600">{title} • {label}</p>
          <p className={`${jetbrainsMono.className} mt-1 text-2xl font-bold`}>{fmt(value)}</p>
        </div>
      ))}
    </div>
  );
}

// ---------- 3D diagram ----------
type Point = [number, number];

// Isometric projection: x = width, y = length, z = height
const at = (x: number, y: number, z: number): Point => [0.866 * (x + y), 0.5 * (x - y) - z];
const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function Label({ point, anchor, children }: { point: Point; anchor: 'start' | 'middle' | 'end'; children: string }) {
  return (
    <text x={point[0]} y={point[1]} textAnchor={anchor} fontSize="17" fontWeight="700" fill="#000" stroke="#fff" strokeWidth="4" paintOrder="stroke">
      {children}
    </text>
  );
}

function Dimension({ from, to }: { from: Point; to: Point }) {
  return (
    <g stroke="#dc2626" strokeWidth="1.5" fill="#dc2626">
      <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} />
      <circle cx={from[0]} cy={from[1]} r="2.5" />
      <circle cx={to[0]} cy={to[1]} r="2.5" />
    </g>
  );
}

type DiagramProps = {
  width: number;
  height: number;
  isCover?: boolean;
  perforated: boolean;
  coating: string;
};

function TrayDiagram({ width, height, isCover = false, perforated, coating }: DiagramProps) {
  const id = isCover ? 'cover' : 'tray';
  const finish = COATING_STYLES[coating];

  // Drawing size is limited so very small or large values still look clear
  const L = 270;
  const W = clamp((width || 300) * 0.6, 110, 200);
  const H = isCover ? 14 : clamp((height || 75) * 0.45, 28, 50);
  const B = 12;

  // Each face: corners and how dark its shade is
  const faces: { corners: number[][]; shade: number }[] = isCover
    ? [
        { corners: [[0, 0, 0], [0, L, 0], [0, L, H], [0, 0, H]], shade: 0.25 },
        { corners: [[0, 0, H], [W, 0, H], [W, L, H], [0, L, H]], shade: 0 },
        { corners: [[W, 0, 0], [W, L, 0], [W, L, H], [W, 0, H]], shade: 0.15 },
      ]
    : [
        { corners: [[0, 0, 0], [W, 0, 0], [W, L, 0], [0, L, 0]], shade: 0.06 },
        { corners: [[0, 0, 0], [0, L, 0], [0, L, H], [0, 0, H]], shade: 0.25 },
        { corners: [[0, 0, H], [B, 0, H], [B, L, H], [0, L, H]], shade: 0 },
        { corners: [[W, 0, 0], [W, L, 0], [W, L, H], [W, 0, H]], shade: 0.15 },
        { corners: [[W - B, 0, H], [W, 0, H], [W, L, H], [W - B, L, H]], shade: 0 },
      ];
  const points = (corners: number[][]) => corners.map(([x, y, z]) => at(x, y, z).join(',')).join(' ');

  // Close-set oval holes [x, y, z], staggered along the length
  const slots = (xs: number[], z: number) =>
    xs.flatMap((x, col) => Array.from({ length: 17 }, (_, row) => [x, 13 + row * 15 + (col % 2) * 7, z]));
  // More width = more columns, more height = more rows on the walls
  const columns = Math.floor((W - 16) / 14) + 1;
  const flat = (z: number) => slots(Array.from({ length: columns }, (_, i) => 8 + (i * (W - 16)) / (columns - 1)), z);
  const wallRows = Math.max(2, Math.floor(H / 10));
  const wall = (x: number) =>
    Array.from({ length: wallRows }, (_, i) => slots([x], (H * (i + 1)) / (wallRows + 1))).flat();

  // Same order as faces
  const holes: number[][][] = isCover
    ? [[], flat(H), slots([W], H / 2)]
    : [flat(0), wall(0), [], wall(W), []];

  const body = (fill: string) =>
    faces.map(({ corners, shade }, i) => (
      <g key={i}>
        <polygon points={points(corners)} fill={fill} stroke="#374151" strokeWidth="1.2" strokeLinejoin="round" />
        <polygon points={points(corners)} fill="#000" opacity={shade} />
        {perforated &&
          holes[i].map(([x, y, z], n) => {
            const [x1, y1] = at(x, y - 3, z);
            const [x2, y2] = at(x, y + 3, z);
            return <line key={n} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#374151" strokeWidth={(isCover ? i === 2 : i !== 0) ? 4 : 5.5} strokeLinecap="round" />;
          })}
      </g>
    ));

  const widthFrom = at(0, -28, 0);
  const widthTo = at(W, -28, 0);
  const lengthFrom = at(W + 28, 0, 0);
  const lengthTo = at(W + 28, L, 0);
  const heightFrom = at(-26, 0, 0);
  const heightTo = at(-26, 0, H);
  const bendPoint = at(isCover ? 0 : B / 2, L * 0.75, isCover ? H / 2 : H);
  const bendText: Point = [bendPoint[0] - 25, bendPoint[1] - 45];

  // Fixed limits keep the labels inside the picture
  const minX = -150;
  const minY = -0.5 * L - H - 60;
  const boxWidth = 0.866 * (W + L) + 330;
  const boxHeight = 0.5 * (L + W) + H + 125;

  const show = (n: number) => (n ? `${n} mm` : '—');
  const widthMid = mid(widthFrom, widthTo);
  const lengthMid = mid(lengthFrom, lengthTo);
  const heightMid = mid(heightFrom, heightTo);

  return (
    <svg viewBox={`${minX} ${minY} ${boxWidth} ${boxHeight}`} className="w-full h-72" role="img" aria-label={`${id} diagram`}>
      <defs>
        {finish && (
          <linearGradient id={`${id}-paint`} x1="0" y1="0" x2="1" y2="1">
            {finish.colors.map((color, i) => (
              <stop key={color} offset={i / 2} stopColor={color} />
            ))}
          </linearGradient>
        )}
        <linearGradient id={`${id}-light`}>
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.85" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          {faces.map(({ corners }, i) => (
            <polygon key={i} points={points(corners)} />
          ))}
        </clipPath>
      </defs>

      {/* key restarts the animation when the selection changes */}
      <g key={`${perforated}-${coating}`} className={`enter ${finish?.effect ?? ''}`}>
        <g className="float">
          <g className="move">
            {body('#d1d5db')}
            {finish && (
              <>
                <g className="coat">{body(`url(#${id}-paint)`)}</g>
                {finish.effect === 'hotdip' && (
                  <g clipPath={`url(#${id}-clip)`} className="coat">
                    {Array.from({ length: 40 }, (_, n) => {
                      // spread the zinc spots over the whole length
                      const [cx, cy] = at((n * 37) % W, (n * 67) % L, isCover ? H : H / 2);
                      return <circle key={n} cx={cx} cy={cy} r={4 + (n % 4) * 2} fill={n % 2 ? '#fff' : '#6b7680'} opacity="0.25" />;
                    })}
                  </g>
                )}
                <g clipPath={`url(#${id}-clip)`}>
                  <rect className="shine" x="-120" y={minY} width="90" height={boxHeight} fill={`url(#${id}-light)`} />
                </g>
              </>
            )}
          </g>
        </g>

        {finish?.effect === 'powder' &&
          Array.from({ length: 30 }, (_, n) => (
            <circle key={n} className="dot" cx="-60" cy={((n * 37) % 160) - 100} r="3.5" fill="#f76707" style={{ animationDelay: `${(n % 15) * 0.08}s` }} />
          ))}
        {finish?.effect === 'hotdip' && (
          <rect className="bath" x="-40" y="0" width={0.866 * (W + L) + 80} height={0.5 * W + 40} rx="18" fill="#aab4bd" />
        )}
      </g>

      <Dimension from={widthFrom} to={widthTo} />
      <Dimension from={lengthFrom} to={lengthTo} />
      {!isCover && <Dimension from={heightFrom} to={heightTo} />}
      <line x1={bendPoint[0]} y1={bendPoint[1]} x2={bendText[0]} y2={bendText[1] + 6} stroke="#dc2626" strokeWidth="1.5" />

      <Label point={[widthMid[0] - 8, widthMid[1] + 22]} anchor="end">{`Width: ${show(width)}`}</Label>
      <Label point={[lengthMid[0] + 10, lengthMid[1] + 22]} anchor="start">{`Length: ${LENGTH} mm`}</Label>
      {!isCover && <Label point={[heightMid[0] - 10, heightMid[1] + 6]} anchor="end">{`Height: ${show(height)}`}</Label>}
      <Label point={bendText} anchor="middle">{`Bending: ${BENDING} mm`}</Label>
    </svg>
  );
}

type Rates = { sheetRate: string; paintRate: string };

type CalculatorProps = {
  savedRates: Rates;
  onRatesSaved: (rates: Rates) => void;
  onSaved: (record: SavedRecord) => void;
  onClose: () => void;
  // ---- loading + toast integration ----
  globalBusy: boolean;
  busyLabel: string;
  setBusyLabel: (label: string) => void;
  showToast: (text: string, type?: 'success' | 'error') => void;
};

function Calculator({
  savedRates,
  onRatesSaved,
  onSaved,
  onClose,
  globalBusy,
  busyLabel,
  setBusyLabel,
  showToast,
}: CalculatorProps) {
  const router = useRouter();
  // Saved rates are filled in automatically
  const [values, setValues] = useState<Record<FieldKey, string>>({ ...DEFAULTS, ...savedRates });
  const [trayType, setTrayType] = useState('');
  const [coating, setCoating] = useState('');
  const tray = calculate(values, coating);
  const cover = calculate(values, coating, true);
  const sections = [
    { name: 'Tray', result: tray },
    { name: 'Cover', result: cover },
  ];
  const [jobName, setJobName] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSaveRates = async () => {
    setSaving(true);
    setBusyLabel('Saving Rates...');
    try {
      const rates = { sheetRate: values.sheetRate, paintRate: values.paintRate };
      await api('PUT', rates);
      onRatesSaved(rates);
      showToast('Rates saved successfully!', 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!values.width || !values.height || !values.gauge || !values.sheetRate) {
      showToast('Width, Height, Gauge aur Sheet Rate likhein', 'error');
      return;
    }
    setSaving(true);
    setBusyLabel('Saving Cable Tray Calculation...');
    try {
      const gauge = GAUGES.find((g) => g.factor === values.gauge)?.gauge ?? '';
      const { record, ratesSaved } = await api('POST', {
        jobName,
        data: { trayType, coating, gauge, values, tray, cover },
      });
      if (ratesSaved) onRatesSaved({ sheetRate: values.sheetRate, paintRate: values.paintRate });
      showToast('Record saved successfully!', 'success');
      onSaved(record); // goes back to the list
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Reset keeps the saved rates
  const handleReset = () => {
    setValues({ ...DEFAULTS, ...savedRates });
    setJobName('');
    setTrayType('');
    setCoating('');
    showToast('Form reset', 'success');
  };

  return (
    <main className={`${manrope.className} min-h-screen bg-white text-black relative`}>
      {/* Top Animated Loading Bar */}
      {globalBusy && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-50 h-1 bg-gray-200 overflow-hidden pointer-events-none"
        >
          <div className="h-full w-1/2 bg-black qt-top-loader-bar" />
        </div>
      )}

      {/* Full-Page Animated Loading Overlay */}
      {globalBusy && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-40 flex items-center justify-center bg-white/75 backdrop-blur-[2px] transition-opacity"
        >
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-black bg-white px-8 py-6 shadow-2xl">
            <div className="relative flex items-center justify-center w-12 h-12">
              <span className="absolute inset-0 rounded-full border-2 border-black qt-pulse-ring" />
              <span className="w-10 h-10 rounded-full border-[3px] border-gray-200 border-t-black animate-spin" />
            </div>
            <div className="text-center">
              <p className="text-sm font-bold text-black tracking-wide">{busyLabel}</p>
              <div className="mt-2 h-1 w-36 rounded-full bg-gray-200 overflow-hidden mx-auto">
                <div className="h-full w-1/2 bg-black qt-top-loader-bar" />
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-[1440px] mx-auto px-2 py-6 sm:px-3 lg:px-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h1 className="text-2xl font-bold">Cable Tray</h1>
          <div className="flex items-center gap-2.5 ml-auto">
            <button type="button" onClick={() => router.push('/home')} className={buttonClass}>
              <FiHome className="w-4 h-4" aria-hidden="true" />
              <span>Home</span>
            </button>
            <button type="button" onClick={onClose} className={buttonClass}>
              <FiArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to List</span>
            </button>
            <button type="button" onClick={handleReset} className={buttonClass}>
              <FiRotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-start gap-6">
          <form onSubmit={(e) => e.preventDefault()} className="flex-1 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
            {[
              { id: 'trayType', label: 'Tray Type', value: trayType, set: setTrayType, options: TRAY_TYPES },
              { id: 'coating', label: 'Coating', value: coating, set: setCoating, options: COATINGS },
            ].map(({ id, label, value, set, options }) => (
              <div key={id}>
                <label htmlFor={id} className={labelClass}>{label}:</label>
                <select id={id} value={value} onChange={(e) => set(e.target.value)} className={`${inputClass} cursor-pointer`}>
                  <option value="">Select {label}</option>
                  {options.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </div>
            ))}
            {FIELDS.map(({ key, label }) => key === 'gauge' ? (
              <div key={key}>
                <label htmlFor={key} className={labelClass}>{label}:</label>
                <select
                  id={key}
                  value={values.gauge}
                  onChange={(e) => setValues((prev) => ({ ...prev, gauge: e.target.value }))}
                  className={`${inputClass} cursor-pointer`}
                >
                  <option value="">Select Gauge</option>
                  {GAUGES.map(({ gauge, factor }) => (
                    <option key={gauge} value={factor}>{gauge} ({factor})</option>
                  ))}
                </select>
              </div>
            ) : (
              <div key={key}>
                <label htmlFor={key} className={labelClass}>{label}:</label>
                <input
                  id={key}
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={key === 'paintRate' && coating === 'Galvanized Iron' ? '' : values[key]}
                  disabled={key === 'paintRate' && coating === 'Galvanized Iron'}
                  onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
                  onWheel={(e) => e.currentTarget.blur()}
                  className={inputClass}
                />
              </div>
            ))}
          </form>

        </div>

        <div className="mt-6 flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-72">
            <label htmlFor="jobName" className={labelClass}>Job Name (optional):</label>
            <input id="jobName" value={jobName} maxLength={120} onChange={(e) => setJobName(e.target.value)} className={inputClass} />
          </div>
          <button type="button" onClick={handleSave} disabled={saving} className={`${buttonClass} !bg-black !text-white disabled:opacity-50`}>
            <FiSave className="w-4 h-4" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save'}</span>
          </button>
          <button type="button" onClick={handleSaveRates} disabled={saving} className={`${buttonClass} disabled:opacity-50`}>
            <span>Save Rates Only</span>
          </button>
        </div>

        <style jsx global>{`
          @keyframes qtBoldCaretBlink {
            0%, 49% { caret-color: #000000; text-shadow: 0 0 0 #000000; }
            50%, 100% { caret-color: transparent; text-shadow: none; }
          }
          @keyframes qtTopProgressSlide {
            0% { transform: translateX(-100%); }
            50% { transform: translateX(0%); }
            100% { transform: translateX(100%); }
          }
          @keyframes qtPulseRing {
            0% { transform: scale(0.88); opacity: 0.55; }
            70% { transform: scale(1.22); opacity: 0; }
            100% { transform: scale(1.22); opacity: 0; }
          }
          .qt-top-loader-bar { animation: qtTopProgressSlide 1.35s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
          .qt-pulse-ring { animation: qtPulseRing 1.5s cubic-bezier(0.24, 0, 0.38, 1) infinite; }
          input.qt-bold-caret:focus, textarea.qt-bold-caret:focus, select.qt-bold-caret:focus {
            font-weight: 600;
            animation: qtBoldCaretBlink 1s steps(1, end) infinite;
          }
        `}</style>

        {/* Cover on the left, tray on the right */}
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[
            { name: 'Cover', isCover: true },
            { name: 'Tray', isCover: false },
          ].map(({ name, isCover }) => (
            <figure key={name} className="rounded-xl border border-gray-300 p-3 overflow-hidden">
              <TrayDiagram
                width={Number(values.width)}
                height={Number(values.height)}
                isCover={isCover}
                perforated={trayType === 'Perforated Type'}
                coating={coating}
              />
              <figcaption className="mt-2 text-center text-sm font-semibold">
                {[name, trayType, coating].filter(Boolean).join(' • ')}
              </figcaption>
            </figure>
          ))}
        </div>

        {sections.map(({ name, result }) => (
          <section key={name}>
            <h2 className="mt-10 mb-3 text-lg font-semibold">
              {name} Calculation
              {(trayType || coating) && (
                <span className="ml-2 text-sm font-medium text-gray-500">
                  {[trayType, coating].filter(Boolean).join(' • ')}
                </span>
              )}
            </h2>
            <div className="overflow-x-auto rounded-xl border border-gray-300">
              <table className="w-full text-sm">
                <tbody>
                  {result.rows.map(([label, steps, value]) => (
                    <tr key={label} className="border-b border-gray-200 last:border-0">
                      <td className="px-4 py-3 font-medium whitespace-nowrap">{label}</td>
                      <td className={`${jetbrainsMono.className} px-4 py-3 text-gray-500 whitespace-nowrap`}>{steps}</td>
                      <td className={`${jetbrainsMono.className} px-4 py-3 text-right font-semibold`}>{value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Totals title={name} total={result.total} perFeet={result.perFeet} perMeter={result.perMeter} />
          </section>
        ))}

        <h2 className="mt-10 text-lg font-semibold">Tray + Cover</h2>
        <Totals
          title="Tray + Cover"
          total={tray.total + cover.total}
          perFeet={tray.perFeet + cover.perFeet}
          perMeter={tray.perMeter + cover.perMeter}
        />
      </div>

      <style>{`
        .enter { animation: enter 0.9s ease-out both; }
        .float { animation: float 4s ease-in-out 1s infinite; }
        @keyframes enter { from { opacity: 0; transform: translateY(25px); } to { opacity: 1; transform: none; } }
        @keyframes float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }
        .shine { opacity: 0; }
        .powder .coat { animation: wipe 2s ease-out both; }
        .dot { opacity: 0; animation: spray 0.8s linear 2; }
        @keyframes wipe { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
        @keyframes spray { 0% { opacity: 1; transform: translateX(0); } 100% { opacity: 0; transform: translateX(260px); } }
        .gi .shine { animation: shine 2.4s linear infinite; }
        @keyframes shine { from { opacity: 1; transform: translateX(0); } to { opacity: 1; transform: translateX(600px); } }
        .hotdip .move { animation: dip 2.6s ease-in-out both; }
        .hotdip .coat { animation: appear 0.1s linear 1.3s both; }
        .hotdip .shine { animation: shine 1.4s linear 2.6s; }
        .bath { animation: bath 2.6s ease-in-out both; }
        @keyframes dip { 0%, 100% { transform: translateY(0); } 45%, 55% { transform: translateY(90px); } }
        @keyframes appear { from { opacity: 0; } to { opacity: 1; } }
        @keyframes bath { 0%, 100% { opacity: 0; } 20%, 75% { opacity: 0.92; } }
        @media (prefers-reduced-motion: reduce) {
          .enter, .float, .move, .coat, .shine { animation: none !important; }
          .dot, .bath { display: none; }
        }
      `}</style>
    </main>
  );
}

// ==================== PAGE (list first, calculator on button) ====================
export default function CableTrayPage() {
  const router = useRouter();
  const [open, setOpen] = useState(false); // true = calculator, false = list
  const [records, setRecords] = useState<SavedRecord[]>([]);
  const [savedRates, setSavedRates] = useState({ sheetRate: '', paintRate: '' });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [busyLabel, setBusyLabel] = useState('Loading Cable Tray...');
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'error') => {
    setToast({ id: Date.now(), text, type });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Load saved rates and list (on page open and on Refresh)
  const load = (isInitial = false) => {
    if (isInitial) {
      setLoading(true);
      setBusyLabel('Loading Cable Tray...');
    } else {
      setRefreshing(true);
      setBusyLabel('Refreshing Cable Tray...');
    }
    api()
      .then(({ rates, records }) => {
        setRecords(records);
        if (rates) setSavedRates({ sheetRate: rates.sheet_rate, paintRate: rates.paint_rate });
        if (!isInitial) showToast('Cable Tray refreshed', 'success');
      })
      .catch((e) => showToast(e.message || 'Failed to load', 'error'))
      .finally(() => {
        if (isInitial) setLoading(false);
        setRefreshing(false);
      });
  };

  useEffect(() => load(true), []);

  const isGlobalBusy = loading || refreshing;
  const effectiveBusyLabel = isGlobalBusy ? busyLabel : 'Processing...';

  const toastNode = toast && (
    <div
      key={toast.id}
      role="status"
      aria-live="polite"
      className={`fixed top-5 right-5 z-50 flex items-center gap-3 max-w-sm rounded-xl border px-4 py-3 text-sm font-medium shadow-xl transition ${
        toast.type === 'success'
          ? 'bg-black text-white border-black'
          : 'bg-white text-red-700 border-red-300'
      }`}
    >
      <span>{toast.text}</span>
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label="Close notification"
        className={`ml-1 text-base leading-none hover:opacity-70 transition cursor-pointer ${
          toast.type === 'success' ? 'text-white' : 'text-red-700'
        }`}
      >
        ×
      </button>
    </div>
  );

  if (open) {
    return (
      <>
        {toastNode}
        <Calculator
          savedRates={savedRates}
          onRatesSaved={setSavedRates}
          onClose={() => setOpen(false)}
          onSaved={(record) => {
            setRecords((prev) => [record, ...prev]);
            setOpen(false);
          }}
          globalBusy={isGlobalBusy}
          busyLabel={effectiveBusyLabel}
          setBusyLabel={setBusyLabel}
          showToast={showToast}
        />
      </>
    );
  }

  return (
    <main className={`${manrope.className} min-h-screen bg-white text-black relative`}>
      {/* Top Animated Loading Bar */}
      {isGlobalBusy && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-50 h-1 bg-gray-200 overflow-hidden pointer-events-none"
        >
          <div className="h-full w-1/2 bg-black qt-top-loader-bar" />
        </div>
      )}

      {/* Full-Page Animated Loading Overlay */}
      {isGlobalBusy && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-40 flex items-center justify-center bg-white/75 backdrop-blur-[2px] transition-opacity"
        >
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-black bg-white px-8 py-6 shadow-2xl">
            <div className="relative flex items-center justify-center w-12 h-12">
              <span className="absolute inset-0 rounded-full border-2 border-black qt-pulse-ring" />
              <span className="w-10 h-10 rounded-full border-[3px] border-gray-200 border-t-black animate-spin" />
            </div>
            <div className="text-center">
              <p className="text-sm font-bold text-black tracking-wide">{effectiveBusyLabel}</p>
              <div className="mt-2 h-1 w-36 rounded-full bg-gray-200 overflow-hidden mx-auto">
                <div className="h-full w-1/2 bg-black qt-top-loader-bar" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastNode}

      <div className="max-w-[1440px] mx-auto px-2 py-6 sm:px-3 lg:px-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h1 className="text-2xl font-bold text-black">Cable Tray</h1>
          <div className="flex flex-wrap items-center justify-end gap-2.5 ml-auto">
            <button type="button" onClick={() => router.push('/home')} className={buttonClass}>
              <FiHome className="w-4 h-4" aria-hidden="true" />
              <span>Home</span>
            </button>
            <button type="button" onClick={() => router.back()} className={buttonClass}>
              <FiArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back</span>
            </button>
            <button
              type="button"
              onClick={() => load(false)}
              disabled={loading || refreshing}
              aria-label="Refresh list"
              title="Refresh"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-300 bg-white text-black hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
            >
              <FiRefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <div className="relative w-52 sm:w-64">
              <FiSearch className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                aria-label="Search"
                className="w-full pl-9 pr-7 py-1.5 text-sm text-black bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-black transition"
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-black cursor-pointer">
                  <FiX className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={loading || refreshing}
              onClick={() => {
                setOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-[15px] leading-none rounded-lg border border-[#d8dce3] bg-white text-[#111315] hover:bg-gray-100 active:bg-gray-200 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <FiPlus className="w-[17px] h-[17px]" aria-hidden="true" />
              <span>New Cable Tray</span>
            </button>
          </div>
        </div>

        <SavedRecords records={records} loading={loading} search={search} />
      </div>

      <style jsx global>{`
        @keyframes qtTopProgressSlide {
          0% { transform: translateX(-100%); }
          50% { transform: translateX(0%); }
          100% { transform: translateX(100%); }
        }
        @keyframes qtPulseRing {
          0% { transform: scale(0.88); opacity: 0.55; }
          70% { transform: scale(1.22); opacity: 0; }
          100% { transform: scale(1.22); opacity: 0; }
        }
        .qt-top-loader-bar { animation: qtTopProgressSlide 1.35s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
        .qt-pulse-ring { animation: qtPulseRing 1.5s cubic-bezier(0.24, 0, 0.38, 1) infinite; }
      `}</style>
    </main>
  );
}