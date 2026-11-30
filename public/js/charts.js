/**
 * Restaurant Pro - Pure Vanilla SVG Chart Renderer
 * Sin dependencias externas pesadas. Gráficos interactivos ligeros y elegantes.
 */

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const Charts = {
  // Gráfico de Área (Ventas de la Semana)
  renderAreaChart(containerId, data) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const width = container.clientWidth || 550;
    const height = container.clientHeight || 240;
    const padding = { top: 20, right: 30, bottom: 40, left: 45 };

    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    const maxVal = Math.max(...data.map(d => d.value), 2000);
    const minVal = 0;

    const points = data.map((d, index) => {
      const x = padding.left + (index / (data.length - 1)) * chartWidth;
      const y = padding.top + chartHeight - ((d.value - minVal) / (maxVal - minVal)) * chartHeight;
      return { x, y, ...d };
    });

    // Curva Catmull-Rom / Bézier
    let pathD = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i === 0 ? 0 : i - 1];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2] || p2;

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;

      pathD += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
    }

    const areaD = `${pathD} L ${points[points.length - 1].x} ${padding.top + chartHeight} L ${points[0].x} ${padding.top + chartHeight} Z`;

    // SVG
    let svg = `
      <svg width="100%" height="100%" viewBox="0 0 ${width} ${height}" style="overflow: visible;">
        <defs>
          <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.0"/>
          </linearGradient>
        </defs>

        <!-- Grid Lines -->
        <line x1="${padding.left}" y1="${padding.top}" x2="${width - padding.right}" y2="${padding.top}" stroke="#272d3e" stroke-dasharray="4"/>
        <line x1="${padding.left}" y1="${padding.top + chartHeight * 0.5}" x2="${width - padding.right}" y2="${padding.top + chartHeight * 0.5}" stroke="#272d3e" stroke-dasharray="4"/>
        <line x1="${padding.left}" y1="${padding.top + chartHeight}" x2="${width - padding.right}" y2="${padding.top + chartHeight}" stroke="#272d3e"/>

        <!-- Y Axis Labels -->
        <text x="${padding.left - 10}" y="${padding.top + 5}" fill="#64748b" font-size="11" text-anchor="end">1.5K</text>
        <text x="${padding.left - 10}" y="${padding.top + chartHeight * 0.5 + 4}" fill="#64748b" font-size="11" text-anchor="end">1K</text>
        <text x="${padding.left - 10}" y="${padding.top + chartHeight + 4}" fill="#64748b" font-size="11" text-anchor="end">0</text>

        <!-- Area Fill -->
        <path d="${areaD}" fill="url(#areaGradient)"/>

        <!-- Stroke Line -->
        <path d="${pathD}" fill="none" stroke="#f59e0b" stroke-width="3.5" stroke-linecap="round"/>

        <!-- Points & X Labels -->
        ${points.map(p => `
          <circle cx="${p.x}" cy="${p.y}" r="5" fill="#f59e0b" stroke="#181b26" stroke-width="2"/>
          <text x="${p.x}" y="${padding.top + chartHeight + 22}" fill="#94a3b8" font-size="12" font-weight="500" text-anchor="middle">${escapeHtml(p.label)}</text>
        `).join('')}
      </svg>
    `;

    container.innerHTML = svg;
  },

  // Gráfico Donut (Productos Más Vendidos)
  renderDonutChart(containerId, segments) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const size = 180;
    const center = size / 2;
    const radius = 68;
    const strokeWidth = 24;
    const circumference = 2 * Math.PI * radius;

    let totalVal = segments.reduce((sum, s) => sum + s.value, 0);
    let currentOffset = 0;

    let circles = segments.map(seg => {
      const percentage = seg.value / totalVal;
      const strokeDasharray = `${circumference * percentage} ${circumference * (1 - percentage)}`;
      const strokeDashoffset = -currentOffset;
      currentOffset += circumference * percentage;

      return `
        <circle cx="${center}" cy="${center}" r="${radius}" 
          fill="none" 
          stroke="${escapeHtml(seg.color)}" 
          stroke-width="${strokeWidth}" 
          stroke-dasharray="${strokeDasharray}" 
          stroke-dashoffset="${strokeDashoffset}"
          stroke-linecap="round"
          style="transition: stroke-width 0.2s;"
        />
      `;
    }).join('');

    container.innerHTML = `
      <div style="display:flex; justify-content:center; align-items:center; position:relative; width:${size}px; height:${size}px; margin:0 auto;">
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="transform: rotate(-90deg);">
          ${circles}
        </svg>
        <div style="position:absolute; text-align:center;">
          <img src="public/img/pizza.svg" style="width:38px; height:38px; border-radius:50%; border:2px solid #f59e0b;" alt="preview"/>
        </div>
      </div>
    `;
  },

  // Gráfico de Barras (Reportes)
  renderBarChart(containerId, data) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const width = container.clientWidth || 550;
    const height = container.clientHeight || 260;
    const padding = { top: 20, right: 20, bottom: 40, left: 45 };

    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    const maxVal = Math.max(...data.map(d => d.value), 1500);
    const barWidth = (chartWidth / data.length) * 0.45;
    const barGap = chartWidth / data.length;

    let bars = data.map((d, i) => {
      const x = padding.left + i * barGap + (barGap - barWidth) / 2;
      const barH = (d.value / maxVal) * chartHeight;
      const y = padding.top + chartHeight - barH;

      return `
        <rect x="${x}" y="${y}" width="${barWidth}" height="${barH}" rx="4" fill="#f59e0b" opacity="0.9" style="transition: all 0.3s;">
          <title>${escapeHtml(d.label)}: ${Number(d.value)}</title>
        </rect>
        <text x="${x + barWidth / 2}" y="${padding.top + chartHeight + 22}" fill="#94a3b8" font-size="11" text-anchor="middle">${escapeHtml(d.label)}</text>
      `;
    }).join('');

    let svg = `
      <svg width="100%" height="100%" viewBox="0 0 ${width} ${height}">
        <!-- Lineas Guía -->
        <line x1="${padding.left}" y1="${padding.top}" x2="${width - padding.right}" y2="${padding.top}" stroke="#272d3e" stroke-dasharray="3"/>
        <line x1="${padding.left}" y1="${padding.top + chartHeight * 0.5}" x2="${width - padding.right}" y2="${padding.top + chartHeight * 0.5}" stroke="#272d3e" stroke-dasharray="3"/>
        <line x1="${padding.left}" y1="${padding.top + chartHeight}" x2="${width - padding.right}" y2="${padding.top + chartHeight}" stroke="#272d3e"/>

        <text x="${padding.left - 10}" y="${padding.top + 4}" fill="#64748b" font-size="11" text-anchor="end">1.5K</text>
        <text x="${padding.left - 10}" y="${padding.top + chartHeight * 0.5 + 4}" fill="#64748b" font-size="11" text-anchor="end">1K</text>
        <text x="${padding.left - 10}" y="${padding.top + chartHeight + 4}" fill="#64748b" font-size="11" text-anchor="end">0</text>

        ${bars}
      </svg>
    `;

    container.innerHTML = svg;
  }
};

window.Charts = Charts;

