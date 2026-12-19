/** Lightweight, dependency-free SVG/CSS chart builders for Wealther. */

import { escapeHtml, formatCopperAsGp } from "./constants.mjs";

/**
 * Build a donut chart.
 * @param {Array<{ key?: string, label: string, value: number, color: string }>} slices
 * @param {{ size?: number, thickness?: number, centerTitle?: string, centerSubtitle?: string }} [options]
 * @returns {HTMLElement}
 */
export function donutChart(slices, { size = 220, thickness = 0.36, centerTitle = "", centerSubtitle = "" } = {}) {
    const container = document.createElement("div");
    container.className = "wealther-donut";
    container.style.setProperty("--wealther-donut-size", `${size}px`);

    const visible = slices.filter((slice) => slice.value > 0);
    const total = visible.reduce((sum, slice) => sum + slice.value, 0);

    if (total <= 0) {
        container.innerHTML = `
            <svg viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="Empty chart">
                <circle cx="50" cy="50" r="${50 - thickness * 50}" fill="none"
                    stroke="currentColor" stroke-opacity="0.15" stroke-width="${thickness * 100}" />
            </svg>
            <div class="wealther-donut-center">
                <span class="wealther-donut-title">${escapeHtml(centerTitle)}</span>
                <span class="wealther-donut-subtitle">${escapeHtml(centerSubtitle)}</span>
            </div>`;
        return container;
    }

    const cx = 50;
    const cy = 50;
    const rOuter = 50;
    const rInner = 50 - thickness * 50;

    let startAngle = -90; // start at 12 o'clock
    const paths = [];
    for (const slice of visible) {
        const sweep = (slice.value / total) * 360;
        const endAngle = startAngle + sweep;
        const category = slice.key ? ` data-category="${escapeHtml(slice.key)}"` : "";
        paths.push(
            `<path class="wealther-donut-slice"${category} d="${donutSlicePath(cx, cy, rOuter, rInner, startAngle, endAngle)}" fill="${slice.color}" stroke="var(--color-background, #fff)" stroke-width="0.6">
                <title>${escapeHtml(slice.label)}: ${escapeHtml(formatCopperAsGp(slice.value))} (${((slice.value / total) * 100).toFixed(1)}%)</title>
            </path>`,
        );
        startAngle = endAngle;
    }

    container.innerHTML = `
        <svg viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="Wealth distribution">
            ${paths.join("")}
        </svg>
        <div class="wealther-donut-center">
            <span class="wealther-donut-title">${escapeHtml(centerTitle)}</span>
            <span class="wealther-donut-subtitle">${escapeHtml(centerSubtitle)}</span>
        </div>`;
    return container;
}

/**
 * SVG path for one donut slice (annulus sector).
 * @returns {string}
 */
function donutSlicePath(cx, cy, rOuter, rInner, startAngle, endAngle) {
    // A full circle can't be drawn with a single arc; split it in half.
    if (endAngle - startAngle >= 359.999) {
        const mid = startAngle + 180;
        return (
            donutSlicePath(cx, cy, rOuter, rInner, startAngle, mid) +
            " " +
            donutSlicePath(cx, cy, rOuter, rInner, mid, endAngle)
        );
    }
    const toRad = (angle) => (angle * Math.PI) / 180;
    const x1 = cx + rOuter * Math.cos(toRad(startAngle));
    const y1 = cy + rOuter * Math.sin(toRad(startAngle));
    const x2 = cx + rOuter * Math.cos(toRad(endAngle));
    const y2 = cy + rOuter * Math.sin(toRad(endAngle));
    const x3 = cx + rInner * Math.cos(toRad(endAngle));
    const y3 = cy + rInner * Math.sin(toRad(endAngle));
    const x4 = cx + rInner * Math.cos(toRad(startAngle));
    const y4 = cy + rInner * Math.sin(toRad(startAngle));
    const largeArc = endAngle - startAngle > 180 ? 1 : 0;
    return [
        `M ${x1.toFixed(3)} ${y1.toFixed(3)}`,
        `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2.toFixed(3)} ${y2.toFixed(3)}`,
        `L ${x3.toFixed(3)} ${y3.toFixed(3)}`,
        `A ${rInner} ${rInner} 0 ${largeArc} 0 ${x4.toFixed(3)} ${y4.toFixed(3)}`,
        "Z",
    ].join(" ");
}

/**
 * Build a horizontal 100%-stacked bar out of colored segments.
 * @param {Array<{ label: string, value: number, color: string }>} segments
 * @param {{ height?: number }} [options]
 * @returns {HTMLElement}
 */
export function stackedBar(segments, { height = 12 } = {}) {
    const container = document.createElement("div");
    container.className = "wealther-stacked-bar";
    container.style.height = `${height}px`;

    const total = segments.reduce((sum, segment) => sum + segment.value, 0);
    if (total <= 0) {
        container.innerHTML = `<div class="wealther-stacked-empty"></div>`;
        return container;
    }

    for (const segment of segments) {
        if (segment.value <= 0) continue;
        const part = document.createElement("div");
        part.className = "wealther-stacked-segment";
        part.style.width = `${(segment.value / total) * 100}%`;
        part.style.background = segment.color;
        part.title = `${segment.label}: ${formatCopperAsGp(segment.value)} (${((segment.value / total) * 100).toFixed(1)}%)`;
        container.appendChild(part);
    }
    return container;
}

/**
 * Build a simple multi-series SVG line chart.
 *
 * @param {Array<{ key?: string, label: string, color: string, points: Array<{ x: number, y: number }> }>} series
 * @param {{
 *  width?: number,
 *  height?: number,
 *  padding?: { top?: number, right?: number, bottom?: number, left?: number },
 *  formatX?: (value: number) => string,
 *  formatY?: (value: number) => string,
 *  formatPointY?: ((value: number) => string)|null,
 *  yMin?: number,
 *  yMax?: number|null,
 *  xTicks?: number[]|null,
 *  referenceLines?: Array<{ y: number, label?: string, title?: string, color?: string, emphasis?: boolean, dashed?: boolean }>,
 * }} [options]
 * @returns {HTMLElement}
 */
export function lineChart(
    series,
    {
        width = 520,
        height = 220,
        padding = {},
        formatX = (value) => String(value),
        formatY = (value) => String(value),
        formatPointY = null,
        yMin = 0,
        yMax = null,
        xTicks = null,
        referenceLines = [],
    } = {},
) {
    const container = document.createElement("div");
    container.className = "wealther-line-chart";

    const visible = (series ?? [])
        .map((entry) => ({
            ...entry,
            points: (entry.points ?? [])
                .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
                .sort((a, b) => a.x - b.x),
        }))
        .filter((entry) => entry.points.length > 0);

    if (visible.length === 0) {
        container.innerHTML = `<div class="wealther-stacked-empty"></div>`;
        return container;
    }

    const pad = { top: 12, right: 12, bottom: 26, left: 58, ...padding };
    const all = visible.flatMap((entry) => entry.points);
    let xMin = Math.min(...all.map((point) => point.x));
    let xMax = Math.max(...all.map((point) => point.x));
    if (xMin === xMax) {
        xMin -= 1;
        xMax += 1;
    }
    const maxY = Math.max(...all.map((point) => point.y), yMin);
    const topY = yMax ?? (maxY > 0 ? maxY * 1.08 : 1);
    const innerWidth = width - pad.left - pad.right;
    const innerHeight = height - pad.top - pad.bottom;
    const x = (value) => pad.left + ((value - xMin) / (xMax - xMin)) * innerWidth;
    const y = (value) => pad.top + innerHeight - ((value - yMin) / (topY - yMin || 1)) * innerHeight;

    let grid = "";
    const gridLines = 4;
    for (let index = 0; index <= gridLines; index++) {
        const value = yMin + ((topY - yMin) * index) / gridLines;
        const py = y(value);
        grid += `<line x1="${pad.left}" y1="${py.toFixed(1)}" x2="${width - pad.right}" y2="${py.toFixed(
            1,
        )}" class="wealther-line-grid" />`;
        grid += `<text x="${pad.left - 6}" y="${(py + 3).toFixed(1)}" text-anchor="end"
            class="wealther-line-axis">${escapeHtml(formatY(value))}</text>`;
    }

    // Static horizontal reference lines (e.g. guideline per party level).
    let lastLabelY = Number.NEGATIVE_INFINITY;
    const referenceMarkup = [...(referenceLines ?? [])]
        .sort((a, b) => Number(a.y) - Number(b.y))
        .map((reference) => {
            const value = Number(reference.y);
            if (!Number.isFinite(value)) return "";
            const py = y(value);
            if (py < pad.top - 0.5 || py > pad.top + innerHeight + 0.5) return "";
            const showLabel = reference.label && Math.abs(py - lastLabelY) >= 10;
            if (showLabel) lastLabelY = py;
            const title = escapeHtml(reference.title ?? reference.label ?? "");
            return `<g class="wealther-line-reference${reference.emphasis ? " is-emphasis" : ""}">
                <line x1="${pad.left}" y1="${py.toFixed(1)}" x2="${width - pad.right}" y2="${py.toFixed(1)}"
                    stroke="${reference.color ?? "rgba(128, 128, 128, 0.35)"}"
                    stroke-width="${reference.emphasis ? 1.4 : 1}"
                    stroke-dasharray="${reference.dashed === false ? "none" : "3 3"}"
                    pointer-events="none" />
                <line x1="${pad.left}" y1="${py.toFixed(1)}" x2="${width - pad.right}" y2="${py.toFixed(1)}"
                    stroke="transparent" stroke-width="12" pointer-events="stroke">
                    <title>${title}</title>
                </line>
                ${
                    showLabel
                        ? `<text x="${width - pad.right - 4}" y="${(py - 2).toFixed(1)}"
                              text-anchor="end" class="wealther-line-reference-label">${escapeHtml(
                                  reference.label,
                              )}<title>${title}</title></text>`
                        : ""
                }
            </g>`;
        })
        .join("");

    // More than three x-axis distinctions: every level when the axis is a
    // small integer range, otherwise a width-based number of evenly spaced
    // ticks.
    const isLevelAxis = all.every((point) => Number.isInteger(point.x)) && xMax - xMin <= 20;
    let tickValues;
    if (Array.isArray(xTicks) && xTicks.length > 0) {
        tickValues = xTicks;
    } else if (isLevelAxis) {
        const step = xMax - xMin <= 10 ? 1 : 2;
        tickValues = [];
        for (let value = Math.ceil(xMin); value <= xMax; value += step) tickValues.push(value);
        if (tickValues.at(-1) !== xMax) tickValues.push(xMax);
    } else {
        const count = Math.max(3, Math.min(8, Math.floor(innerWidth / 80)));
        tickValues = Array.from(
            { length: count },
            (_, index) => xMin + ((xMax - xMin) * index) / (count - 1),
        );
    }

    const xLabels = tickValues
        .map((tick) => {
            const anchor = tick === xMin ? "start" : tick === xMax ? "end" : "middle";
            return `<text x="${x(tick).toFixed(1)}" y="${height - 8}" text-anchor="${anchor}"
                class="wealther-line-axis">${escapeHtml(formatX(tick))}</text>`;
        })
        .join("");

    // When lines overlap, alternate their dashes so both colors stay visible.
    const tolerance = Math.max(1, (topY - yMin) * 0.01);
    const overlaps = (a, b) => {
        const byX = new Map(b.points.map((point) => [point.x, point.y]));
        let common = 0;
        let close = 0;
        for (const point of a.points) {
            if (!byX.has(point.x)) continue;
            common++;
            if (Math.abs(point.y - byX.get(point.x)) <= tolerance) close++;
        }
        return common >= 2 && close / common >= 0.9;
    };
    const adjacency = visible.map(() => new Set());
    for (let i = 0; i < visible.length; i++) {
        for (let j = i + 1; j < visible.length; j++) {
            if (
                !visible[i].excludeOverlap &&
                !visible[j].excludeOverlap &&
                overlaps(visible[i], visible[j])
            ) {
                adjacency[i].add(j);
                adjacency[j].add(i);
            }
        }
    }
    const dashByIndex = new Map();
    const visited = new Set();
    for (let i = 0; i < visible.length; i++) {
        if (visited.has(i) || adjacency[i].size === 0) continue;
        const component = [];
        const queue = [i];
        visited.add(i);
        while (queue.length > 0) {
            const current = queue.shift();
            component.push(current);
            for (const neighbor of adjacency[current]) {
                if (visited.has(neighbor)) continue;
                visited.add(neighbor);
                queue.push(neighbor);
            }
        }
        component.sort((a, b) => a - b);
        component.forEach((index, position) => {
            dashByIndex.set(index, {
                array: `6 ${6 * (component.length - 1)}`,
                offset: -6 * position,
            });
        });
    }

    const paths = visible
        .map((entry, index) => {
            const points = entry.points
                .map((point) => `${x(point.x).toFixed(1)},${y(point.y).toFixed(1)}`)
                .join(" ");
            const dots = entry.points
                .map((point) => {
                    const cx = x(point.x).toFixed(1);
                    const cy = y(point.y).toFixed(1);
                    const title = escapeHtml(
                        `${entry.label}: ${(formatPointY ?? formatY)(point.y)} (${
                            point.label ?? formatX(point.x)
                        })`,
                    );
                    // A small visible dot plus a larger invisible hit area, so
                    // every point is easy to hover.
                    return `<g class="wealther-line-point">
                        <circle cx="${cx}" cy="${cy}" r="2.5" fill="${entry.color}" pointer-events="none" />
                        <circle cx="${cx}" cy="${cy}" r="10" fill="transparent" pointer-events="all">
                            <title>${title}</title>
                        </circle>
                    </g>`;
                })
                .join("");
            const dash = dashByIndex.get(index);
            const line =
                entry.points.length > 1
                    ? `<polyline points="${points}" fill="none" stroke="${entry.color}"
                        stroke-width="${entry.strokeWidth ?? 1.8}"${
                            dash
                                ? ` stroke-dasharray="${dash.array}" stroke-dashoffset="${dash.offset}"`
                                : entry.dashed
                                  ? ' stroke-dasharray="5 4"'
                                  : ""
                        }>
                        <title>${escapeHtml(entry.label)}</title>
                    </polyline>`
                    : "";
            return line + dots;
        })
        .join("");

    container.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img"
        aria-label="${escapeHtml(visible.map((entry) => entry.label).join(", "))}">
        ${grid}${referenceMarkup}${paths}${xLabels}
    </svg>`;
    return container;
}

/**
 * Build the party-wealth gauge: a track from 0 to `maxRatio` (default 250% of
 * the guideline), a colored fill, a marker at the 100% guideline position and
 * optional markers for typical Paizo adventure loot (150% / 200%).
 *
 * @param {{
 *  ratio: number,
 *  color: string,
 *  maxRatio?: number,
 *  markers?: Array<{ ratio: number, label?: string, className?: string, title?: string }>,
 *  hint?: string,
 * }} options
 * @returns {HTMLElement}
 */
export function budgetGauge({ ratio, color, maxRatio = 2.5, markers = [], hint = "" }) {
    const container = document.createElement("div");
    container.className = "wealther-gauge";

    const clamped = Number.isFinite(ratio) ? Math.min(maxRatio, Math.max(0, ratio)) : 0;
    const fillPercent = (clamped / maxRatio) * 100;

    const allMarkers = [{ ratio: 1, label: "100%", className: "is-guideline" }, ...markers].filter(
        (marker) => marker.ratio > 0 && marker.ratio <= maxRatio,
    );

    const markerHtml = allMarkers
        .map((marker) => {
            const left = (marker.ratio / maxRatio) * 100;
            const title = marker.title ?? marker.label ?? `${Math.round(marker.ratio * 100)}%`;
            return `<div class="wealther-gauge-marker ${marker.className ?? ""}" style="left: ${left.toFixed(2)}%;"
                title="${escapeHtml(title)}"></div>`;
        })
        .join("");

    const labelHtml = allMarkers
        .map((marker) => {
            const left = (marker.ratio / maxRatio) * 100;
            return `<span class="wealther-gauge-marker-label ${marker.className ?? ""}"
                style="left: ${left.toFixed(2)}%;">${escapeHtml(marker.label ?? `${Math.round(marker.ratio * 100)}%`)}</span>`;
        })
        .join("");

    container.innerHTML = `
        <div class="wealther-gauge-top">
            <div class="wealther-gauge-track">
                <div class="wealther-gauge-fill" style="width: ${fillPercent.toFixed(2)}%; background: ${color};"></div>
                ${markerHtml}
            </div>
        </div>
        <div class="wealther-gauge-labels">
            <span class="wealther-gauge-edge">0%</span>
            ${labelHtml}
            <span class="wealther-gauge-edge">${Math.round(maxRatio * 100)}%</span>
        </div>
        ${hint ? `<div class="wealther-gauge-hint">${escapeHtml(hint)}</div>` : ""}`;
    return container;
}