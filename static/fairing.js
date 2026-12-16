// Fairing side-view diagrams for the watchlist. Profile math in meters,
// drawn as inline SVG. Numbers come from each JSON fairing object;
// nothing is guessed beyond a generic ogive sketch when only total height
// and max diameter are known (New Glenn Rev C, unpublished cone height).
// one-pagers.js calls fairingSvg from the page renderer. This file loads
// first (JS_FILES in pipeline/config.py) and uses esc from app.js.

function fmtMeters(m) {
  if (m == null || Number.isNaN(Number(m))) return '';
  const n = Number(m);
  let s = n.toFixed(3).replace(/\.?0+$/, '');
  if (s.indexOf('.') === -1 && n % 1 !== 0) s = n.toFixed(3);
  return s + ' m';
}

function fairingDiagramKind(f) {
  if (!f || f.diagram === 'none') return 'text';
  if (f.envelope_diameter_m != null && f.total_height_m != null) return 'envelope';
  if (f.outer_diameter_m != null && f.envelope_diameter_m == null) return 'outer';
  return 'text';
}

function fairingProfilePoints(f) {
  const pts = [];
  if (!f || fairingDiagramKind(f) !== 'envelope') return pts;
  const envR = Number(f.envelope_diameter_m) / 2;
  const total = Number(f.total_height_m);
  const steps = f.cylinder_steps;
  if (Array.isArray(steps) && steps.length) {
    const first = steps[0];
    pts.push({y: 0, r: Number(first.diameter_m) / 2});
    pts.push({y: Number(first.height_m), r: Number(first.diameter_m) / 2});
    for (let i = 1; i < steps.length; i++) {
      const prev = steps[i - 1];
      const step = steps[i];
      const yShoulder = Number(prev.height_m);
      const rWide = Number(step.diameter_m) / 2;
      pts.push({y: yShoulder, r: rWide});
      pts.push({y: Number(step.height_m), r: rWide});
    }
  } else {
    pts.push({y: 0, r: envR});
    const cyl = f.cylinder_height_m;
    if (cyl != null) pts.push({y: Number(cyl), r: envR});
    else if (f.generic_cone) pts.push({y: total * 0.78, r: envR});
  }
  const og = f.ogive_stations;
  if (Array.isArray(og)) {
    for (const st of og) {
      const y = Number(st.height_m);
      const r = st.tip_width_m != null ? Number(st.tip_width_m) / 2 : Number(st.diameter_m) / 2;
      const last = pts[pts.length - 1];
      if (last && y < last.y + 1e-6) continue;
      if (last && Math.abs(y - last.y) < 1e-6) {
        if (r < last.r) last.r = r;
        continue;
      }
      pts.push({y, r});
    }
  } else if (f.cone_height_m != null && f.cylinder_height_m != null) {
    pts.push({y: total, r: Math.max(0.04, envR * 0.06)});
  } else if (f.generic_cone) {
    pts.push({y: total, r: 0.06});
  } else if (pts.length === 1 || pts[pts.length - 1].y < total) {
    pts.push({y: total, r: Math.max(0.04, envR * 0.05)});
  }
  return pts;
}
function outerOnlyProfilePoints(f) {
  const outerR = Number(f.outer_diameter_m) / 2;
  const visualH = Number(f.outer_diameter_m) * 2.6;
  const coneFrac = 0.22;
  const cylH = visualH * (1 - coneFrac);
  return [
    {y: 0, r: outerR},
    {y: cylH, r: outerR},
    {y: visualH, r: Math.max(0.05, outerR * 0.04)},
  ];
}

function outerShellProfilePoints(f, envPts) {
  const outerR = f.outer_diameter_m != null ? Number(f.outer_diameter_m) / 2 : null;
  if (outerR == null) return null;
  // Constant published fairing OD; ogive follows the envelope taper in proportion.
  const peak = Math.max(...envPts.map(p => p.r), 0.01);
  return envPts.map(p => ({
    y: p.y,
    r: p.r <= peak * 0.15 ? outerR * (p.r / peak) : outerR,
  }));
}

// Right-half profile {y,r} with y upward from the base; mirror for the full volume.
function fairingSymmetricPath(pts, cx, scale, toY) {
  let d = `M ${cx} ${toY(0)}`;
  for (const p of pts) d += ` L ${cx + p.r * scale} ${toY(p.y)}`;
  for (let i = pts.length - 1; i >= 0; i--) {
    d += ` L ${cx - pts[i].r * scale} ${toY(pts[i].y)}`;
  }
  return d + ' Z';
}

function fairingHalfOutline(pts, cx, scale, toY, side) {
  const sign = side === 'left' ? -1 : 1;
  let d = `M ${cx} ${toY(0)}`;
  for (const p of pts) d += ` L ${cx + sign * p.r * scale} ${toY(p.y)}`;
  return d;
}

function fairingDimHoriz(x1, x2, y, label) {
  const mx = (x1 + x2) / 2;
  return `<g class="op-fairing-dim">
    <line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"/>
    <line x1="${x1}" y1="${y - 3}" x2="${x1}" y2="${y + 3}"/>
    <line x1="${x2}" y1="${y - 3}" x2="${x2}" y2="${y + 3}"/>
    <text x="${mx}" y="${y + 14}" class="op-fairing-dim-label">${esc(label)}</text>
  </g>`;
}

function fairingDimVert(x, yBot, yTop, label, side) {
  const my = (yBot + yTop) / 2;
  const right = side !== 'left';
  const tx = right ? x + 4 : x - 4;
  const anchor = right ? 'op-fairing-dim-label-right' : 'op-fairing-dim-label-left';
  return `<g class="op-fairing-dim op-fairing-dim-vert">
    <line x1="${x}" y1="${yBot}" x2="${x}" y2="${yTop}"/>
    <line x1="${x - 3}" y1="${yBot}" x2="${x + 3}" y2="${yBot}"/>
    <line x1="${x - 3}" y1="${yTop}" x2="${x + 3}" y2="${yTop}"/>
    <text x="${tx}" y="${my + 4}" class="op-fairing-dim-label ${anchor}">${esc(label)}</text>
  </g>`;
}

function fairingLabelWidth(label) {
  // Rough width for 11px SVG text in user units (keeps labels inside viewBox).
  return String(label).length * 6.4 + 10;
}

function fairingLayout(f, kind) {
  const padL = 20;
  let padR = 88;
  const padT = 24;
  const padB = 56;
  const envPts = kind === 'outer' ? outerOnlyProfilePoints(f) : fairingProfilePoints(f);
  const total = kind === 'outer'
    ? envPts[envPts.length - 1].y
    : Number(f.total_height_m);
  const shellPts = kind === 'envelope'
    ? (outerShellProfilePoints(f, envPts) || envPts)
    : envPts;
  const maxR = Math.max(
    ...shellPts.map(p => p.r),
    ...envPts.map(p => p.r),
    0.01,
  );
  const drawW = 220;
  const scale = Math.min(drawW / (2 * maxR), 190 / total);
  const bodyW = 2 * maxR * scale;
  const bodyH = total * scale;
  const toY = y => padT + (total - y) * scale;
  let padL2 = padL;
  if (kind === 'envelope') {
    const envR = Number(f.envelope_diameter_m) / 2 * scale;
    const cx0 = padL + maxR * scale;
    const xH = cx0 + envR + 34;
    const heightLbl = `Height ${fmtMeters(total)}`;
    const cylLbl = f.cylinder_height_m != null ? `Cylinder ${fmtMeters(f.cylinder_height_m)}` : '';
    if (f.cylinder_height_m != null) {
      // Cylinder dim sits left of the envelope; pad so its label clears the edge.
      const need = 46 + envR + fairingLabelWidth(cylLbl) + 8 - maxR * scale;
      padL2 = Math.max(padL, need);
    }
    const dimRight = xH + 4 + fairingLabelWidth(heightLbl);
    padR = Math.max(padR, dimRight - (padL + bodyW) + 14);
  }
  const xDimY = toY(0) + 28;
  const padBneed = xDimY + 18 - (padT + bodyH);
  const padB2 = Math.max(padB, padBneed + 10);
  const cx2 = padL2 + maxR * scale;
  const vw = padL2 + bodyW + padR;
  const vh = padT + bodyH + padB2;
  return {envPts, shellPts, total, maxR, scale, vw, vh, cx: cx2, toY, padL: padL2, padR, padT, padB: padB2, bodyH};
}

function fairingSvg(f) {
  const kind = fairingDiagramKind(f);
  if (kind === 'text') return '';
  const L = fairingLayout(f, kind);
  const {envPts, shellPts, total, scale, vw, vh, cx, toY, bodyH} = L;
  const yBase = toY(0);
  const yTop = toY(total);
  const shell = `<path class="op-fairing-shell" fill="none" d="${fairingHalfOutline(shellPts, cx, scale, toY, 'right')}"/>
    <path class="op-fairing-shell" fill="none" d="${fairingHalfOutline(shellPts, cx, scale, toY, 'left')}"/>`;
  const split = `<line class="op-fairing-split" x1="${cx}" y1="${yBase}" x2="${cx}" y2="${yTop}"/>`;
  const env = kind === 'envelope'
    ? `<path class="op-fairing-env" d="${fairingSymmetricPath(envPts, cx, scale, toY)}"/>`
    : '';
  const dims = [];
  const xDimY = toY(0) + 28;
  if (kind === 'envelope') {
    const r = Number(f.envelope_diameter_m) / 2 * scale;
    dims.push(fairingDimHoriz(cx - r, cx + r, xDimY,
      `Envelope Ø ${fmtMeters(f.envelope_diameter_m)}`));
    const xH = cx + r + 34;
    dims.push(fairingDimVert(xH, yBase, yTop, `Height ${fmtMeters(total)}`, 'right'));
    if (f.cylinder_height_m != null) {
      dims.push(fairingDimVert(cx - r - 34, yBase, toY(f.cylinder_height_m),
        `Cylinder ${fmtMeters(f.cylinder_height_m)}`, 'left'));
    }
  } else {
    const od = Number(f.outer_diameter_m);
    const r = od / 2 * scale;
    dims.push(fairingDimHoriz(cx - r, cx + r, xDimY, `Outer Ø ${fmtMeters(od)}`));
  }
  return `<svg class="op-fairing-svg" viewBox="0 0 ${vw} ${vh}" role="img"` +
    ` aria-label="Fairing ${kind === 'envelope' ? 'envelope' : 'outline'} diagram">
    ${env}
    ${shell}
    ${split}
    ${dims.join('')}
  </svg>`;
}
