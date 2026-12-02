import { Cesium } from './cesiumRuntime.js'
import { buffer, polygon } from '@turf/turf';
import { addGeometricRouteTube } from './core/geometricRouteTube.js';
import { createLocalProjection } from './core/enu.js';
import { getHorizontalLinePolygonIntersections, polygonArea } from './core/polygon.js';
function altitudeFromGsdCm(gsdCm, lens) {
    if (lens.gsdAxis === 'vertical')
        return gsdCm * lens.focalLengthMm * lens.imageHeightPx / (lens.sensorHeightMm * 100);
    return (gsdCm * lens.focalLengthMm * lens.imageWidthPx) / (lens.sensorWidthMm * 100);
}
/** 每个地图实例共用一次本地模型加载，加载失败后允许重试。 */
export function useGeometric(viewer) {
    const layers = new Layer3DTile(viewer, false);
    const id = 'local-out';
    let pending;
    function load(tilesetUrl) {
        pending ??= layers.loadTileset(id, tilesetUrl).catch(error => {
            pending = undefined;
            throw error;
        });
        return pending;
    }
    const drawing = createBoxDrawing(viewer);
    return { load, focus: () => layers.zoomToTileset(id), ...drawing,
        dispose() { drawing.clearDrawing(); layers.destroy(); } };
}
function geographicPoint(point) {
    const p = Cesium.Cartographic.fromCartesian(point);
    return { lng: Cesium.Math.toDegrees(p.longitude), lat: Cesium.Math.toDegrees(p.latitude), altitude: p.height };
}
function prismCorners(box, bottom, top) {
    const datum = box.baseCorners[0].altitude;
    return {
        base: box.baseCorners.map(p => ({ ...p, altitude: box.topCorners ? p.altitude + bottom - datum : bottom })),
        roof: box.topCorners?.map(p => ({ ...p, altitude: p.altitude + top - datum - box.heightMeters }))
            ?? box.baseCorners.map(p => ({ ...p, altitude: top })),
    };
}
export function editGeometricPrism(original, edit) {
    let base = original.base.slice(), roof = original.roof.slice();
    if ('index' in edit) {
        for (const ring of [base, roof]) {
            ring[edit.index] = { ...ring[edit.index], lng: edit.lng, lat: edit.lat };
        }
    }
    else {
        const shift = (point) => ({ ...point, altitude: point.altitude + edit.deltaHeight });
        if (edit.layer !== 'roof')
            base = base.map(shift);
        if (edit.layer !== 'base')
            roof = roof.map(shift);
    }
    return { footprint: base, baseCorners: base, topCorners: roof, heightMeters: roof[0].altitude - base[0].altitude };
}
function edgeCross(a, b, c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function convexWinding(points) {
    const count = points.length;
    const winding = Math.sign(edgeCross(points[0], points[1], points[2]));
    for (let i = 0; i < count; i++) {
        const next = (i + 1) % count;
        for (let j = 0; j < count; j++) {
            if (j !== i && j !== next && edgeCross(points[i], points[next], points[j]) * winding <= 0.0001)
                return 0;
        }
    }
    return winding;
}
function simplePolygonWinding(points) {
    const tolerance = 0.0001;
    const side = (value) => Math.abs(value) <= tolerance ? 0 : Math.sign(value);
    const onSegment = (a, b, p) => p.x >= Math.min(a.x, b.x) - tolerance && p.x <= Math.max(a.x, b.x) + tolerance
        && p.y >= Math.min(a.y, b.y) - tolerance && p.y <= Math.max(a.y, b.y) + tolerance;
    let area = 0;
    for (const [i, a] of points.entries()) {
        const next = (i + 1) % points.length;
        const b = points[next], c = points[(next + 1) % points.length];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 0.01)
            return 0;
        if (!side(edgeCross(a, b, c)) && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0)
            return 0;
        area += a.x * b.y - b.x * a.y;
        for (let j = i + 2; j < points.length; j++) {
            if (i === 0 && j === points.length - 1)
                continue;
            const p = points[j], q = points[(j + 1) % points.length];
            const abP = side(edgeCross(a, b, p)), abQ = side(edgeCross(a, b, q));
            const pqA = side(edgeCross(p, q, a)), pqB = side(edgeCross(p, q, b));
            if ((abP * abQ < 0 && pqA * pqB < 0) || (!abP && onSegment(a, b, p)) || (!abQ && onSegment(a, b, q))
                || (!pqA && onSegment(p, q, a)) || (!pqB && onSegment(p, q, b)))
                return 0;
        }
    }
    return side(area);
}
// 样例 default_l 可见光为 28.109834 m @ 1 cm/px，其他镜头使用项目相机模型。
export function geometricMetersPerGsd(lens) {
    return lens ? altitudeFromGsdCm(1, lens) : 28.1098342541436;
}
export function buildGeometricEntry(first, takeoff, clearance, climb) {
    if (takeoff?.altitude === undefined)
        return [];
    const safe = takeoff.altitude + clearance;
    const raised = climb === 'inclined' ? safe : Math.max(safe, first.ellipsoidHeightM);
    const origin = { ...first, lng: takeoff.lng, lat: takeoff.lat, ellipsoidHeightM: takeoff.altitude };
    const entry = [origin, { ...origin, ellipsoidHeightM: raised }];
    if (raised > first.ellipsoidHeightM)
        entry.push({ ...first, ellipsoidHeightM: raised });
    return entry;
}
/** mappingPrism 的水平侧扫预览；每层保持高度，相邻层反向，镜头朝向侧面。 */
export function planGeometricRoute(box, params = {}) {
    const { baseCorners, heightMeters } = box;
    const cornerCount = baseCorners.length;
    if (cornerCount < 3 || baseCorners.some(p => !Number.isFinite(p.lng) ||
        !Number.isFinite(p.lat) || Math.abs(p.lat) >= 90 || Math.abs(p.lng) > 180 || !Number.isFinite(p.altitude))) {
        throw new Error('侧扫航线至少需要三个有效的包围盒底角');
    }
    if (params.gsdCm !== undefined && params.surfaceDistanceM !== undefined) {
        throw new Error('请指定 GSD 或相对被摄面距离中的一项');
    }
    // 样例 default_l 可见光：由 28.109834 m @ 1 cm/px，以及两份样例的层距、
    // 等距触发间隔反推有效画幅 4032 × 3024。仅对该默认模式应用校准。
    const metersPerGsd = geometricMetersPerGsd(params.lens);
    const surfaceDistanceM = params.surfaceDistanceM ?? (params.gsdCm ?? 1) * metersPerGsd;
    const gsdCm = surfaceDistanceM / metersPerGsd;
    const sideOverlap = params.sideOverlapPct ?? 70;
    const headingOverlap = params.headingOverlapPct ?? 80;
    if (![sideOverlap, headingOverlap].every(v => Number.isFinite(v) && v >= 0 && v < 100)) {
        throw new Error('重叠率须在 0% 至 100% 之间，不能达到 100%');
    }
    const vertical = params.direction === 'vertical';
    const footprintWidth = gsdCm / 100 * (params.lens?.imageWidthPx ?? 4032);
    const footprintHeight = gsdCm / 100 * (params.lens?.imageHeightPx ?? 3024);
    const layerSpacingM = (vertical ? footprintWidth : footprintHeight) * (1 - sideOverlap / 100);
    const photoSpacingM = (vertical ? footprintHeight : footprintWidth) * (1 - headingOverlap / 100);
    if (![surfaceDistanceM, gsdCm, layerSpacingM, photoSpacingM].every(v => Number.isFinite(v) && v > 0)) {
        throw new Error('相机参数、GSD 和被摄面距离必须有效且大于零');
    }
    const { geoidOffsetM, bottomAslM, topAslM } = params;
    if ((bottomAslM !== undefined || topAslM !== undefined || geoidOffsetM !== undefined) && !Number.isFinite(geoidOffsetM)) {
        throw new Error('使用 ASL 高度需要当地 EGM96 高差');
    }
    const bottom = bottomAslM === undefined ? baseCorners[0].altitude : bottomAslM + geoidOffsetM;
    const top = topAslM === undefined ? bottom + heightMeters : topAslM + geoidOffsetM;
    if (!Number.isFinite(top - bottom) || top <= bottom)
        throw new Error('测区顶部高度必须高于底部');
    const layerCount = vertical ? 1 : Math.max(1, Math.floor((top - bottom) / layerSpacingM));
    if (layerCount > 10000)
        throw new Error('分层过多，请检查 GSD、距离和高度单位');
    const firstHeight = (bottom + top - (layerCount - 1) * layerSpacingM) / 2;
    const projection = createLocalProjection(baseCorners[0]);
    const corners = baseCorners.map(projection.toLocal);
    const edgeNormals = (polygon) => polygon.map((p, i) => {
        const next = polygon[(i + 1) % cornerCount];
        const dx = next.x - p.x, dy = next.y - p.y;
        if (Math.hypot(dx, dy) < 0.01)
            throw new Error('包围盒底边过短');
        return Math.atan2(-dx, dy);
    });
    const normals = edgeNormals(corners);
    const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
    const winding = simplePolygonWinding(corners);
    if (!winding)
        throw new Error('测区边线不能交叉、重叠或自接触');
    const useBufferedRing = !convexWinding(corners);
    if (box.topCorners && (box.topCorners.length !== cornerCount || box.topCorners.some(p => !Number.isFinite(p.lng)
        || !Number.isFinite(p.lat) || Math.abs(p.lat) >= 90 || Math.abs(p.lng) > 180 || !Number.isFinite(p.altitude)))) {
        throw new Error('侧扫航线需要与底角一一对应的有效顶角');
    }
    const prism = box.topCorners ? prismCorners(box, bottom, top) : undefined;
    const edited = prism && prism.base.some((p, i) => {
        const q = prism.roof[i];
        return Math.abs(p.altitude - bottom) > 1e-6 || Math.abs(q.altitude - top) > 1e-6
            || Math.abs(p.lng - q.lng) > 1e-10 || Math.abs(p.lat - q.lat) > 1e-10;
    }) ? prism : undefined;
    const roof = edited?.roof.map(projection.toLocal);
    if (edited && useBufferedRing)
        throw new Error('凹形测区的顶面和底面需上下对应');
    if (edited && Math.min(...edited.roof.map(p => p.altitude)) <= Math.max(...edited.base.map(p => p.altitude))) {
        throw new Error('每个顶角都必须高于底角');
    }
    const slice = (t) => corners.map((p, i) => {
        const q = roof?.[i] ?? p;
        return { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) };
    });
    if (roof) {
        const middle = slice(0.5);
        for (let i = 0; i < cornerCount; i++) {
            const next = (i + 1) % cornerCount;
            for (let j = 0; j < cornerCount; j++) {
                if (j === i || j === next)
                    continue;
                const cross = (polygon) => winding * edgeCross(polygon[i], polygon[next], polygon[j]);
                const start = cross(corners), end = cross(roof);
                const quadratic = 2 * (end + start - 2 * cross(middle));
                const linear = end - start - quadratic;
                const minimum = quadratic > 0 ? Math.max(0, Math.min(1, -linear / (2 * quadratic))) : 0;
                if (Math.min(start, end, start + minimum * (linear + minimum * quadratic)) <= 0.0001) {
                    throw new Error('顶底面变形后侧面不能交叉');
                }
            }
        }
    }
    const ring = [];
    if (useBufferedRing) {
        const boundary = baseCorners.map(p => [p.lng, p.lat]);
        const expanded = buffer(polygon([[...boundary, boundary[0]]]), surfaceDistanceM, { units: 'meters', steps: 12 });
        if (expanded?.geometry.type !== 'Polygon')
            throw new Error('无法生成测区的连续外侧航线');
        const exterior = expanded.geometry.coordinates[0].slice(0, -1);
        for (const [lng, lat] of exterior) {
            const point = projection.toLocal({ lng: lng, lat: lat });
            let nearest = Infinity, headingDeg = 0;
            for (const [i, a] of corners.entries()) {
                const b = corners[(i + 1) % cornerCount];
                const dx = b.x - a.x, dy = b.y - a.y;
                const ratio = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
                const x = a.x + dx * ratio - point.x, y = a.y + dy * ratio - point.y;
                const distance = Math.hypot(x, y);
                if (distance < nearest) {
                    nearest = distance;
                    headingDeg = Math.atan2(x, y) * 180 / Math.PI;
                }
            }
            ring.push({ lng: lng, lat: lat, headingDeg, corner: 0, fraction: 0 });
        }
    }
    else
        for (const [i, corner] of corners.entries()) {
            const previous = normals[(i + cornerCount - 1) % cornerCount];
            const sweep = turn(previous, normals[i]);
            if (sweep * winding <= 0)
                throw new Error('底角必须沿凸包围盒顺序排列');
            const start = previous + (winding < 0 ? Math.PI : 0);
            const steps = Math.ceil(Math.abs(sweep) / (Math.PI / 18));
            for (let j = 0; j <= steps; j++) {
                const angle = start + sweep * j / steps;
                const x = Math.cos(angle), y = Math.sin(angle);
                ring.push({ ...projection.toLngLat({ x: corner.x + surfaceDistanceM * x, y: corner.y + surfaceDistanceM * y }),
                    headingDeg: Math.atan2(-x, -y) * 180 / Math.PI, corner: i, fraction: j / steps });
            }
        }
    const coverage = params.coveragePct ?? 100;
    const offset = params.offsetDeg ?? 0;
    if (!Number.isFinite(coverage) || coverage <= 0 || coverage > 100 || !Number.isFinite(offset)) {
        throw new Error('请检查覆盖率与覆盖偏转角');
    }
    const speed = params.speedMps ?? 5.1;
    const transitSpeed = params.transitSpeedMps ?? 15;
    if (![speed, transitSpeed].every(value => Number.isFinite(value) && value > 0))
        throw new Error('航线速度必须大于零');
    const ringWinding = useBufferedRing ? simplePolygonWinding(ring.map(projection.toLocal)) : winding;
    if (!ringWinding)
        throw new Error('侧扫航线外边界无效，请检查测区和拍摄距离');
    const forwardRing = ringWinding > 0 ? ring : [...ring].reverse();
    const points = [...forwardRing, forwardRing[0]];
    const local = points.map(projection.toLocal);
    const lengths = [0];
    const segments = local.slice(1).map((b, i) => {
        const a = local[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        const start = lengths[i];
        lengths.push(start + length);
        return { a, dx, dy, length, start };
    });
    const circumference = lengths[lengths.length - 1];
    function editedRingPoint(index, t, polygon, angles) {
        const { corner, fraction } = points[index];
        const p = polygon[corner];
        const previous = angles[(corner + cornerCount - 1) % cornerCount];
        const angle = previous + (winding < 0 ? Math.PI : 0) + fraction * turn(previous, angles[corner]);
        const h0 = edited.base[corner].altitude;
        const h1 = edited.roof[corner].altitude;
        return { x: p.x + surfaceDistanceM * Math.cos(angle), y: p.y + surfaceDistanceM * Math.sin(angle),
            heading: Math.atan2(-Math.cos(angle), -Math.sin(angle)) * 180 / Math.PI, height: h0 + t * (h1 - h0) };
    }
    function sample(distance, height, layer) {
        const d = ((distance % circumference) + circumference) % circumference;
        const i = lengths.findIndex(length => length > d) - 1;
        const { a, dx, dy, length, start } = segments[i];
        const ratio = (d - start) / length;
        if (edited) {
            const t = Math.max(0, Math.min(1, (height - bottom) / (top - bottom)));
            const polygon = slice(t), angles = edgeNormals(polygon);
            const from = editedRingPoint(i, t, polygon, angles), to = editedRingPoint(i + 1, t, polygon, angles);
            const delta = ((to.heading - from.heading + 540) % 360) - 180;
            return { ...projection.toLngLat({ x: from.x + ratio * (to.x - from.x), y: from.y + ratio * (to.y - from.y) }),
                headingDeg: from.heading + ratio * delta, ellipsoidHeightM: from.height + ratio * (to.height - from.height), layer };
        }
        const previous = points[i].headingDeg;
        const angle = ((points[i + 1].headingDeg - previous + 540) % 360) - 180;
        return { ...projection.toLngLat({ x: a.x + dx * ratio, y: a.y + dy * ratio }),
            headingDeg: previous + ratio * angle, ellipsoidHeightM: height, layer };
    }
    const home = params.takeoff && projection.toLocal(params.takeoff);
    let anchor = 0;
    if (home) {
        let nearest = Infinity;
        for (const { a, dx, dy, length, start } of segments) {
            const ratio = Math.max(0, Math.min(1, ((home.x - a.x) * dx + (home.y - a.y) * dy) / length ** 2));
            const distance = Math.hypot(a.x + ratio * dx - home.x, a.y + ratio * dy - home.y);
            if (distance < nearest) {
                nearest = distance;
                anchor = start + ratio * length;
            }
        }
    }
    let seam = anchor;
    if (offset % 360) {
        // The two FlightHub samples move the seam by azimuth about the survey center.
        const center = cornerCount === 4
            ? { x: (corners[0].x + corners[2].x) / 2, y: (corners[0].y + corners[2].y) / 2 }
            : corners.reduce((sum, p) => ({ x: sum.x + p.x / cornerCount, y: sum.y + p.y / cornerCount }), { x: 0, y: 0 });
        const origin = projection.toLocal(sample(anchor, bottom, 0));
        const angle = Math.atan2(origin.y - center.y, origin.x - center.x) + offset * Math.PI / 180;
        const x = Math.cos(angle), y = Math.sin(angle);
        for (const { a, dx, dy, length, start } of segments) {
            const ax = a.x - center.x, ay = a.y - center.y;
            const divisor = dx * y - dy * x;
            if (Math.abs(divisor) < 1e-9)
                continue;
            const ratio = (ay * x - ax * y) / divisor;
            if (ratio >= -1e-9 && ratio <= 1 + 1e-9 && (ax + ratio * dx) * x + (ay + ratio * dy) * y > 0) {
                seam = start + Math.max(0, Math.min(1, ratio)) * length;
                break;
            }
        }
    }
    function arc(start, end) {
        const lap = Math.floor(start / circumference) * circumference;
        const cuts = lengths.slice(1).flatMap(length => [length + lap, length + lap + circumference])
            .filter(length => length > start + 1e-6 && length < end - 1e-6).sort((a, b) => a - b);
        return [start, ...cuts, end];
    }
    const waypoints = [];
    let sidePassCount = layerCount;
    const span = circumference * coverage / 100;
    if (vertical) {
        sidePassCount = Math.max(1, Math.floor(span / layerSpacingM));
        if (sidePassCount > 10000)
            throw new Error('航带过密，请增加被摄面距离');
        const margin = (span - (sidePassCount - 1) * layerSpacingM) / 2;
        for (let i = 0; i < sidePassCount; i++) {
            const d = seam + margin + i * layerSpacingM;
            const up = (i % 2 === 0) === (params.startPosition !== 'top');
            const startHeight = up ? bottom : top;
            if (i)
                waypoints.push(...arc(d - layerSpacingM, d).slice(1, -1).map(cut => sample(cut, startHeight, i)));
            const endHeight = up ? top : bottom;
            const divisions = edited ? 8 : 1;
            for (let step = 0; step <= divisions; step++)
                waypoints.push(sample(d, startHeight + (endHeight - startHeight) * step / divisions, i));
        }
    }
    else {
        const startLead = coverage === 100 ? Math.min(layerSpacingM * 0.1, 1, circumference / 8) : 0;
        const radius = Math.min(4.99, Math.max(0, layerSpacingM / 2 - 0.01), (span - 2 * startLead) / 4);
        // DJI's full-coverage bands end at the arc tangencies. The opposing turn tips
        // overlap slightly, while the two level flight ends still leave an opening.
        const tipOverlap = Math.min(1, radius / 3);
        const opening = coverage === 100 ? Math.max(2 * startLead, 2 * radius - tipOverlap) : 0;
        const start = seam + startLead;
        const distances = arc(start, start + span - opening);
        const reverse = [...distances].reverse();
        for (let i = 0; i < layerCount; i++) {
            const z = firstHeight + i * layerSpacingM;
            const direction = i % 2 ? -1 : 1;
            const line = direction > 0 ? distances : reverse;
            waypoints.push(...line.map(d => sample(d, z, i)));
            if (i === layerCount - 1)
                break;
            const end = line[line.length - 1];
            // Continue along the incoming tangent into the opening before reversing.
            for (let j = 1; j <= 8; j++) {
                const angle = j * Math.PI / 16;
                waypoints.push(sample(end + direction * radius * Math.sin(angle), z + radius * (1 - Math.cos(angle)), i));
            }
            for (let j = 0; j < 8; j++) {
                const angle = j * Math.PI / 16;
                waypoints.push(sample(end + direction * radius * Math.cos(angle), z + layerSpacingM - radius * (1 - Math.sin(angle)), i + 1));
            }
        }
    }
    if (!vertical && params.startPosition === 'top')
        waypoints.reverse();
    const topWaypoints = [];
    if (params.includeTop) {
        const polygon = roof ?? corners;
        // 司空顶面航线沿最长边扫描。外扩量来自 libppe 的 mappingPrism 结果：
        // 航带两侧覆盖到半个画幅高再加 2m，航线两端伸出 2m + 30m 转弯引入 + 0.389 倍画幅高。
        let span = 0, ux = 1, uy = 0;
        for (let i = 0; i < polygon.length; i++) {
            const a = polygon[i], b = polygon[(i + 1) % polygon.length];
            const length = Math.hypot(b.x - a.x, b.y - a.y);
            if (length > span) {
                span = length;
                ux = (b.x - a.x) / length;
                uy = (b.y - a.y) / length;
            }
        }
        const aligned = polygon.map(p => ({ x: p.x * ux + p.y * uy, y: p.y * ux - p.x * uy }));
        const minX = Math.min(...aligned.map(p => p.x)), maxX = Math.max(...aligned.map(p => p.x));
        const minY = Math.min(...aligned.map(p => p.y)), maxY = Math.max(...aligned.map(p => p.y));
        const spacing = footprintWidth * (1 - sideOverlap / 100);
        const crossExpand = footprintHeight / 2 + 2;
        const apex = 32 + footprintHeight * 0.389;
        const cover = maxY - minY + 2 * crossExpand;
        const count = Math.max(1, Math.round(cover / spacing));
        if (count > 10000)
            throw new Error('顶面航带过密，请增加被摄面距离');
        const yStart = (minY + maxY) / 2 - (count - 1) * spacing / 2;
        const spanAt = (y) => {
            const ends = getHorizontalLinePolygonIntersections(aligned, y);
            const xs = [];
            for (let j = 0; j + 1 < ends.length; j += 2)
                xs.push(ends[j], ends[j + 1]);
            return xs.length ? [Math.min(...xs), Math.max(...xs)] : null;
        };
        const roofHeight = edited ? Math.max(...edited.roof.map(p => p.altitude)) : top;
        const heading = Math.atan2(ux, uy) * 180 / Math.PI;
        const buildTop = (flip) => {
            const points = [];
            const place = (x, y, headingDeg, layer) => points.push({
                ...projection.toLngLat({ x: x * ux - y * uy, y: x * uy + y * ux }),
                headingDeg, ellipsoidHeightM: roofHeight + surfaceDistanceM, layer,
            });
            // 转弯半径只取航带间距的一半。两端沿航向错开时，先补到更外侧再转弯，不能把整段错距当成直径画成大半圆。
            const pushTopTurn = (from, to, headingDeg, bulge) => {
                const outward = bulge >= 0 ? 1 : -1;
                const turnX = outward > 0 ? Math.max(from.x, to.x) : Math.min(from.x, to.x);
                const dy = to.y - from.y;
                const radius = Math.abs(dy) / 2;
                if (radius < 0.3)
                    return;
                const ySign = dy >= 0 ? 1 : -1;
                if (Math.abs(turnX - from.x) > 0.3)
                    place(turnX, from.y, headingDeg, -2);
                const steps = 6;
                for (let s = 1; s < steps; s++) {
                    const angle = Math.PI * s / steps;
                    place(turnX + outward * radius * Math.sin(angle), from.y + ySign * radius * (1 - Math.cos(angle)), headingDeg, -2);
                }
                if (Math.abs(turnX - to.x) > 0.3)
                    place(turnX, to.y, headingDeg, -2);
            };
            let previousEnd = null;
            for (let i = 0; i < count; i++) {
                const y = yStart + i * spacing;
                // 扫出测区的航带不能改用整条包围盒，否则会和相邻短航带之间甩出一段半圆。
                const inside = Math.min(maxY - 1e-4, Math.max(minY + 1e-4, y));
                const span = spanAt(y) ?? spanAt(inside) ?? [minX, maxX];
                const x0 = span[0] - apex;
                const x1 = span[1] + apex;
                const forward = (i % 2 === 0) !== flip;
                const fromX = forward ? x0 : x1;
                const toX = forward ? x1 : x0;
                const lineHeading = forward ? heading : heading + 180;
                if (previousEnd)
                    pushTopTurn(previousEnd, { x: fromX, y }, lineHeading, forward ? -1 : 1);
                place(fromX, y, lineHeading, -1);
                place(toX, y, lineHeading, -1);
                previousEnd = { x: toX, y };
            }
            return points;
        };
        const forwardTop = buildTop(false);
        const flippedTop = buildTop(true);
        const reverseTop = (points) => points.slice().reverse().map(point => ({
            ...point,
            headingDeg: ((point.headingDeg + 180) % 360 + 360) % 360,
        }));
        const candidates = [forwardTop, reverseTop(forwardTop), flippedTop, reverseTop(flippedTop)];
        // 四周航线先飞完时，从离它结束点最近的顶面端点进入；顶面先飞时，顶面要在离四周航线起点最近的端点结束。
        const startsAtTop = params.startPosition === 'top';
        const sidePoint = waypoints.length ? (startsAtTop ? waypoints[0] : waypoints[waypoints.length - 1]) : null;
        const entryDistance = (points) => {
            if (!sidePoint)
                return 0;
            const entry = startsAtTop ? points[points.length - 1] : points[0];
            const from = projection.toLocal(sidePoint);
            const to = projection.toLocal(entry);
            return Math.hypot(from.x - to.x, from.y - to.y);
        };
        topWaypoints.push(...candidates.reduce((best, points) => entryDistance(points) < entryDistance(best) ? points : best));
    }
    const captureLength = (points, onlyCapture = false) => points.slice(1).reduce((total, point, i) => {
        const previous = points[i];
        if (onlyCapture && (previous.layer === -2 || point.layer === -2))
            return total;
        const a = projection.toLocal(previous), b = projection.toLocal(point);
        return total + Math.hypot(a.x - b.x, a.y - b.y, previous.ellipsoidHeightM - point.ellipsoidHeightM);
    }, 0);
    const topDistanceM = captureLength(topWaypoints, true), sideDistanceM = captureLength(waypoints);
    const topPhotoSpacingM = footprintHeight * (1 - headingOverlap / 100);
    const topSpeed = Math.min(speed, topPhotoSpacingM / (params.lens?.minShootIntervalSec ?? 0.7));
    let routePoints = waypoints;
    if (topWaypoints.length) {
        const startsAtTop = params.startPosition === 'top';
        const sideEnd = startsAtTop ? waypoints[0] : waypoints[waypoints.length - 1];
        const crossing = { ...sideEnd, ellipsoidHeightM: topWaypoints[0].ellipsoidHeightM, layer: -2 };
        routePoints = startsAtTop ? [...topWaypoints, crossing, ...waypoints] : [...waypoints, crossing, ...topWaypoints];
    }
    const perimeter = corners.reduce((sum, point, i) => {
        const next = corners[(i + 1) % corners.length];
        return sum + Math.hypot(point.x - next.x, point.y - next.y);
    }, 0);
    let sideArea = perimeter * (top - bottom);
    let topArea = polygonArea(corners);
    if (edited && roof) {
        const base3d = corners.map((p, i) => ({ ...p, z: edited.base[i].altitude }));
        const roof3d = roof.map((p, i) => ({ ...p, z: edited.roof[i].altitude }));
        const triangleArea = (a, b, c) => {
            const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z;
            const u = c.x - a.x, v = c.y - a.y, w = c.z - a.z;
            return Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / 2;
        };
        sideArea = base3d.reduce((sum, a, i) => {
            const j = (i + 1) % cornerCount;
            return sum + triangleArea(a, base3d[j], roof3d[j]) + triangleArea(a, roof3d[j], roof3d[i]);
        }, 0);
        topArea = roof3d.slice(2).reduce((total, p, i) => total + triangleArea(roof3d[0], roof3d[i + 1], p), 0);
    }
    const areaM2 = sideArea * coverage / 100 + (params.includeTop ? topArea : 0);
    const entry = buildGeometricEntry(routePoints[0], params.takeoff, params.clearanceM ?? 20, params.climb);
    const distanceM = captureLength([...entry, ...routePoints]);
    const durationSec = sideDistanceM / speed + topDistanceM / topSpeed
        + Math.max(0, distanceM - sideDistanceM - topDistanceM) / transitSpeed;
    const photos = 1 + Math.floor(sideDistanceM / photoSpacingM)
        + (params.includeTop ? 1 + Math.floor(topDistanceM / topPhotoSpacingM) : 0);
    return { surfaceDistanceM, gsdCm, layerSpacingM, photoSpacingM, deformed: Boolean(edited), bottomEllipsoidM: bottom, topEllipsoidM: top,
        bottomAslM: geoidOffsetM === undefined ? undefined : bottom - geoidOffsetM,
        topAslM: geoidOffsetM === undefined ? undefined : top - geoidOffsetM, layerCount: sidePassCount,
        areaM2, distanceM, durationSec, photos, shootType: params.shootType ?? 'time', shootIntervalSec: photoSpacingM / speed, sideSpeed: speed,
        topPhotoSpacingM,
        transitSpeed, topSpeed, waypoints: routePoints, entry };
}
/** 单次绘制占用画布输入。取消返回 null，完成后保留实体直到 clearDrawing。 */
function createBoxDrawing(viewer) {
    const { scene, camera, entities } = viewer;
    const canvas = scene.canvas;
    const drawn = new Set();
    let removeTube;
    let previewPositions = [];
    let previewPlan;
    let stopPlayback;
    let cancel;
    const prismEntities = new Set();
    let prismSides;
    const handles = new Map();
    let editablePrism;
    let routeStart;
    function removeEntities() {
        stopPlayback?.();
        previewPositions = [];
        previewPlan = undefined;
        if (!viewer.isDestroyed()) {
            for (const entity of drawn)
                entities.remove(entity);
            if (prismSides)
                scene.primitives.remove(prismSides);
            scene.requestRender();
        }
        prismSides = undefined;
        drawn.clear();
        prismEntities.clear();
        handles.clear();
        editablePrism = undefined;
        routeStart = undefined;
        removeTube?.();
        removeTube = undefined;
    }
    function startDrawing(onInvalid) {
        if (viewer.isDestroyed() || scene.mode !== Cesium.SceneMode.SCENE3D) {
            throw new Error('请在三维地图中绘制几何体');
        }
        cancel?.();
        removeEntities();
        return new Promise(resolve => {
            const input = new AbortController();
            const options = { capture: true, signal: input.signal };
            const oldCursor = canvas.style.cursor;
            const points = [];
            const blue = Cesium.Color.DODGERBLUE;
            const outline = entities.add({ polyline: {
                    positions: [], width: 3, material: blue, arcType: Cesium.ArcType.NONE
                } });
            drawn.add(outline);
            canvas.style.cursor = 'crosshair';
            camera.cancelFlight();
            let plane;
            let box;
            let corners = [];
            let center;
            let lastHeightY;
            let height = 0;
            function end(result) {
                input.abort();
                canvas.style.cursor = oldCursor;
                cancel = undefined;
                removeEntities();
                resolve(result);
            }
            cancel = () => end(null);
            function pickBase(e) {
                const rect = canvas.getBoundingClientRect();
                const pixel = new Cesium.Cartesian2(e.clientX - rect.left, e.clientY - rect.top);
                const ray = camera.getPickRay(pixel);
                if (!ray)
                    return;
                if (plane)
                    return Cesium.IntersectionTests.rayPlane(ray, plane);
                return (scene.pickPositionSupported && scene.pickPosition(pixel)) ||
                    scene.globe?.pick(ray, scene) || camera.pickEllipsoid(pixel);
            }
            function drawOutline(preview) {
                const path = preview ? [...points, preview] : [...points];
                if (path.length >= 3)
                    path.push(path[0]);
                outline.polyline.positions = path;
                scene.requestRender();
            }
            function addPoint(e) {
                if (box || e.detail > 1 || e.button !== 0)
                    return;
                const point = pickBase(e);
                if (!point || points.some(p => Cesium.Cartesian3.distance(p, point) < 0.05))
                    return;
                if (!plane) {
                    const up = scene.globe.ellipsoid.geodeticSurfaceNormal(point);
                    plane = Cesium.Plane.fromPointNormal(point, up);
                }
                points.push(point);
                drawn.add(entities.add({ position: point, point: {
                        pixelSize: 7, color: Cesium.Color.WHITE, outlineColor: blue, outlineWidth: 2
                    } }));
                drawOutline();
            }
            function setHeight(y) {
                const bottom = corners[0].altitude;
                const centerAt = (h) => Cesium.Cartesian3.fromDegrees(center.lng, center.lat, h);
                const metersPerPixel = camera.getPixelSize(new Cesium.BoundingSphere(centerAt(bottom + height), 0), scene.drawingBufferWidth, scene.drawingBufferHeight) * scene.drawingBufferHeight / canvas.clientHeight;
                height = Math.max(0, height + ((lastHeightY ?? y) - y) * metersPerPixel);
                lastHeightY = y;
                const top = bottom + height;
                box.position = centerAt(top);
                const roof = corners.map(p => Cesium.Cartesian3.fromDegrees(p.lng, p.lat, top));
                box.polygon.hierarchy = new Cesium.PolygonHierarchy(roof);
                box.polyline.positions = [...roof, roof[0]];
                box.wall.maximumHeights = Array(corners.length + 1).fill(top);
                box.wall.show = height > 0.001;
                box.label.text = `${height.toFixed(1)} m`;
                scene.requestRender();
            }
            function confirm(e) {
                if (box) {
                    setHeight(e.clientY);
                    if (height > 0)
                        end({
                            footprint: corners, baseCorners: corners, heightMeters: height
                        });
                    return;
                }
                if (points.length < 3) {
                    onInvalid?.('请至少点选三个底角。');
                    return;
                }
                const picked = points.map(geographicPoint);
                const bottom = picked[0].altitude;
                const projection = createLocalProjection(picked[0]);
                const local = picked.map(projection.toLocal);
                if (!simplePolygonWinding(local)) {
                    onInvalid?.('测区边线不能交叉、重叠或自接触。');
                    return;
                }
                onInvalid?.('');
                corners = picked.map(p => ({ ...p, altitude: bottom }));
                const average = local.reduce((sum, p) => ({ x: sum.x + p.x / local.length, y: sum.y + p.y / local.length }), { x: 0, y: 0 });
                center = { ...projection.toLngLat(average), altitude: bottom };
                const base = corners.map(p => Cesium.Cartesian3.fromDegrees(p.lng, p.lat, bottom));
                const boundary = [...base, base[0]];
                outline.polyline.positions = boundary;
                box = entities.add({
                    polygon: { perPositionHeight: true, material: blue.withAlpha(0.22) },
                    polyline: { width: 2, material: blue, arcType: Cesium.ArcType.NONE },
                    wall: { positions: boundary, minimumHeights: Array(boundary.length).fill(bottom), material: blue.withAlpha(0.16) },
                    label: { font: '14px sans-serif', showBackground: true, disableDepthTestDistance: Infinity }
                });
                drawn.add(box);
                canvas.style.cursor = 'ns-resize';
                setHeight(e.clientY);
            }
            // Ctrl 起手的整段拖动交给 Cesium，包括先松开 Ctrl 后发生的抬键和点击。
            const stop = (e) => e.stopImmediatePropagation();
            let cameraGesture = false;
            for (const type of ['pointerdown', 'mousedown']) {
                canvas.addEventListener(type, e => {
                    cameraGesture = e.ctrlKey;
                    if (cameraGesture)
                        lastHeightY = undefined;
                    else
                        stop(e);
                }, options);
            }
            for (const type of ['pointerup', 'mouseup']) {
                canvas.addEventListener(type, e => {
                    if (!cameraGesture && !e.ctrlKey)
                        stop(e);
                }, options);
            }
            canvas.addEventListener('click', e => {
                stop(e);
                if (!cameraGesture && !e.ctrlKey)
                    addPoint(e);
            }, options);
            canvas.addEventListener('pointermove', e => {
                if (e.ctrlKey || (cameraGesture && e.buttons !== 0)) {
                    lastHeightY = undefined;
                    return;
                }
                stop(e);
                if (box)
                    setHeight(e.clientY);
                else if (points.length)
                    drawOutline(pickBase(e));
            }, options);
            for (const type of ['dblclick', 'contextmenu']) {
                canvas.addEventListener(type, e => {
                    stop(e);
                    e.preventDefault();
                    if (!cameraGesture && !e.ctrlKey)
                        confirm(e);
                }, options);
            }
            window.addEventListener('keydown', e => {
                if (e.key === 'Escape') {
                    stop(e);
                    end(null);
                }
                if (e.key === 'Backspace' && !box && points.length) {
                    e.preventDefault();
                    stop(e);
                    points.pop();
                    const marker = [...drawn].pop();
                    entities.remove(marker);
                    drawn.delete(marker);
                    if (!points.length)
                        plane = undefined;
                    drawOutline();
                    onInvalid?.('');
                }
            }, options);
        });
    }
    function renderPrism(prism, editable = false) {
        const world = (p) => Cesium.Cartesian3.fromDegrees(p.lng, p.lat, p.altitude);
        const bottom = prism.base.map(world), top = prism.roof.map(world);
        const blue = Cesium.Color.DODGERBLUE;
        for (const entity of prismEntities) {
            entities.remove(entity);
            drawn.delete(entity);
        }
        prismEntities.clear();
        handles.clear();
        editablePrism = editable ? prism : undefined;
        if (prismSides)
            scene.primitives.remove(prismSides);
        prismSides = undefined;
        const add = (options) => {
            const entity = entities.add(options);
            drawn.add(entity);
            prismEntities.add(entity);
            return entity;
        };
        const face = (positions, opacity) => add({
            polygon: { hierarchy: new Cesium.PolygonHierarchy(positions), perPositionHeight: true, material: blue.withAlpha(opacity) },
        });
        const edge = (positions) => add({ polyline: { positions, width: 2, material: blue, arcType: Cesium.ArcType.NONE } });
        if (editable) {
            // Split faces along the same diagonal on each side, including non-planar quads.
            for (const ring of [bottom, top])
                face(ring, 0.22);
            const sideFaces = [];
            for (let i = 0; i < bottom.length; i++) {
                const j = (i + 1) % bottom.length;
                for (const positions of [[bottom[i], bottom[j], top[j]], [bottom[i], top[j], top[i]]]) {
                    sideFaces.push(new Cesium.GeometryInstance({
                        geometry: Cesium.CoplanarPolygonGeometry.fromPositions({ positions, vertexFormat: Cesium.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT }),
                        attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(blue.withAlpha(0.16)) },
                    }));
                }
                edge([bottom[i], top[i]]);
            }
            prismSides = scene.primitives.add(new Cesium.Primitive({
                geometryInstances: sideFaces, appearance: new Cesium.PerInstanceColorAppearance({ flat: true }),
                asynchronous: false, allowPicking: false,
            }));
        }
        else {
            face(top, 0.22);
            add({ wall: { positions: [...bottom, bottom[0]], minimumHeights: prism.base.map(p => p.altitude).concat(prism.base[0].altitude),
                    maximumHeights: prism.roof.map(p => p.altitude).concat(prism.roof[0].altitude),
                    material: blue.withAlpha(0.16), outline: true, outlineColor: blue } });
        }
        if (!editable)
            return;
        edge([...bottom, bottom[0]]);
        edge([...top, top[0]]);
        for (const layer of ['base', 'roof']) {
            const ring = layer === 'base' ? bottom : top;
            ring.forEach((position, index) => handles.set(add({ position, point: {
                    pixelSize: 12, color: Cesium.Color.WHITE, outlineColor: blue, outlineWidth: 2,
                } }), { layer, index }));
        }
        const center = Cesium.BoundingSphere.fromPoints([...bottom, ...top]).center;
        handles.set(add({ position: center, label: {
                text: '⬆', font: 'bold 32px sans-serif', fillColor: blue, outlineColor: Cesium.Color.WHITE,
                outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE, disableDepthTestDistance: Infinity,
            } }), 'lift');
    }
    function editBox(onEdit, canEdit, signal) {
        const V = Cesium.Cartesian3;
        const controller = scene.screenSpaceCameraController;
        let finish;
        const options = { capture: true, signal };
        const pixel = (e) => {
            const rect = canvas.getBoundingClientRect();
            return new Cesium.Cartesian2(e.clientX - rect.left, e.clientY - rect.top);
        };
        canvas.addEventListener('pointerdown', e => {
            if (e.button !== 0 || e.ctrlKey || !editablePrism || !canEdit() || finish)
                return;
            const picked = scene.drillPick(pixel(e)).find((item) => handles.has(item.id));
            const handle = picked && handles.get(picked.id);
            if (!handle)
                return;
            const original = editablePrism;
            const position = picked.id.position.getValue(viewer.clock.currentTime);
            const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(position);
            const plane = Cesium.Plane.fromPointNormal(position, up);
            const intersect = (event) => {
                const ray = camera.getPickRay(pixel(event));
                return ray && Cesium.IntersectionTests.rayPlane(ray, plane);
            };
            const vertical = handle === 'lift' || e.shiftKey;
            const origin = vertical ? undefined : intersect(e);
            if (!vertical && !origin)
                return;
            const metersPerPixel = camera.getPixelSize(new Cesium.BoundingSphere(position, 0), scene.drawingBufferWidth, scene.drawingBufferHeight) * scene.drawingBufferHeight / canvas.clientHeight;
            if (!Number.isFinite(metersPerPixel) || metersPerPixel <= 0)
                return;
            const drag = new AbortController();
            const wasEnabled = controller.enableInputs;
            const cursor = canvas.style.cursor;
            controller.enableInputs = false;
            canvas.style.cursor = vertical ? 'ns-resize' : 'grabbing';
            e.preventDefault();
            e.stopImmediatePropagation();
            let frame;
            let pendingMove;
            finish = () => {
                if (frame !== undefined)
                    cancelAnimationFrame(frame);
                drag.abort();
                if (!viewer.isDestroyed())
                    controller.enableInputs = wasEnabled;
                canvas.style.cursor = cursor;
                finish = undefined;
            };
            const dragOptions = { capture: true, signal: drag.signal };
            const update = () => {
                if (frame !== undefined)
                    cancelAnimationFrame(frame);
                frame = undefined;
                const move = pendingMove;
                pendingMove = undefined;
                if (!move || !canEdit())
                    return;
                if (handle === 'lift' || vertical) {
                    onEdit(editGeometricPrism(original, {
                        layer: handle === 'lift' ? 'lift' : handle.layer,
                        deltaHeight: (e.clientY - move.clientY) * metersPerPixel,
                    }));
                    return;
                }
                const next = intersect(move);
                if (!next || !origin)
                    return;
                const { lng, lat } = geographicPoint(V.add(position, V.subtract(next, origin, new V()), new V()));
                onEdit(editGeometricPrism(original, { index: handle.index, lng, lat }));
            };
            window.addEventListener('pointermove', move => {
                if (move.pointerId !== e.pointerId)
                    return;
                if (!canEdit() || !(move.buttons & 1)) {
                    finish?.();
                    return;
                }
                move.stopImmediatePropagation();
                pendingMove = move;
                frame ??= requestAnimationFrame(update);
            }, dragOptions);
            for (const type of ['pointerup', 'pointercancel']) {
                window.addEventListener(type, end => {
                    if (end.pointerId !== e.pointerId)
                        return;
                    end.stopImmediatePropagation();
                    try {
                        if (type === 'pointerup')
                            update();
                    }
                    finally {
                        finish?.();
                    }
                }, dragOptions);
            }
            window.addEventListener('blur', () => finish?.(), dragOptions);
        }, options);
        signal.addEventListener('abort', () => finish?.(), { once: true });
        return () => finish?.();
    }
    function renderRouteStart(position) {
        if (routeStart) {
            entities.remove(routeStart);
            drawn.delete(routeStart);
        }
        routeStart = entities.add({ position, label: {
                text: 'S', font: 'bold 14px sans-serif', showBackground: true,
                backgroundColor: Cesium.Color.DODGERBLUE,
                pixelOffset: new Cesium.Cartesian2(0, -16), disableDepthTestDistance: Infinity,
            } });
        drawn.add(routeStart);
    }
    return {
        startDrawing,
        editBox,
        previewImported(mission, takeoff) {
            removeEntities();
            const bottom = mission.base[0].altitude;
            renderPrism(prismCorners({ footprint: mission.base, baseCorners: mission.base, heightMeters: mission.height }, bottom, bottom + mission.height));
            const flight = mission.points.map(p => ({ lng: p.lng, lat: p.lat, ellipsoidHeightM: p.altitude }));
            const entry = buildGeometricEntry(flight[0], takeoff, mission.clearance, mission.climb);
            const positions = [...entry, ...flight].map(p => Cesium.Cartesian3.fromDegrees(p.lng, p.lat, p.ellipsoidHeightM));
            removeTube = addGeometricRouteTube(scene, positions, 0.23, 1);
            renderRouteStart(positions[entry.length]);
            viewer.resize();
            camera.flyToBoundingSphere(Cesium.BoundingSphere.fromPoints(positions), {
                offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-40), 0)
            });
            scene.requestRender();
        },
        previewRoute(box, params) {
            const route = planGeometricRoute(box, params);
            const positions = [...route.entry, ...route.waypoints].map(p => Cesium.Cartesian3.fromDegrees(p.lng, p.lat, p.ellipsoidHeightM));
            renderPrism(prismCorners(box, route.bottomEllipsoidM, route.topEllipsoidM), true);
            const radius = 0.36 * Math.min(0.65, route.layerSpacingM * 0.16, route.surfaceDistanceM * 0.12);
            const dispose = addGeometricRouteTube(scene, positions, radius, 1);
            renderRouteStart(positions[route.entry.length]);
            removeTube?.();
            removeTube = dispose;
            stopPlayback?.();
            previewPositions = positions;
            previewPlan = route;
            scene.requestRender();
            return route;
        },
        simulate(finish, onStop) {
            stopPlayback?.();
            const plan = previewPlan;
            if (!plan)
                throw new Error('请先生成航线');
            const positions = [...previewPositions];
            const source = [...plan.entry, ...plan.waypoints];
            const speeds = source.map((point, index) => {
                if (index <= plan.entry.length || point.layer === -2 || source[index - 1]?.layer === -2)
                    return plan.transitSpeed;
                return point.layer === -1 ? plan.topSpeed : plan.sideSpeed;
            });
            const append = (point) => {
                positions.push(Cesium.Cartesian3.fromDegrees(point.lng, point.lat, point.ellipsoidHeightM));
                speeds.push(plan.transitSpeed);
            };
            const last = plan.waypoints[plan.waypoints.length - 1];
            const target = finish === 'goHome' ? plan.entry[0] : finish === 'gotoFirstWaypoint' ? plan.waypoints[0] : undefined;
            if (target) {
                const height = Math.max(last.ellipsoidHeightM, target.ellipsoidHeightM, plan.entry[1]?.ellipsoidHeightM ?? -Infinity, plan.topEllipsoidM + plan.surfaceDistanceM);
                append({ ...last, ellipsoidHeightM: height });
                append({ ...target, ellipsoidHeightM: height });
                append(target);
            }
            else if (finish === 'autoLand') {
                const ground = scene.globe.getHeight(Cesium.Cartographic.fromDegrees(last.lng, last.lat));
                if (!Number.isFinite(ground) || ground >= last.ellipsoidHeightM)
                    throw new Error('当前地形高度不足以预览原地降落');
                append({ ...last, ellipsoidHeightM: ground });
            }
            const marker = entities.add({ position: positions[0], point: {
                    pixelSize: 10, color: Cesium.Color.ORANGE, outlineColor: Cesium.Color.WHITE, outlineWidth: 2,
                    disableDepthTestDistance: Infinity
                } });
            let segment = 1, travelled = 0, previous = performance.now(), frameId = 0;
            stopPlayback = () => {
                cancelAnimationFrame(frameId);
                entities.remove(marker);
                scene.requestRender();
                stopPlayback = undefined;
                onStop();
            };
            function advance(now) {
                let seconds = (now - previous) / 1000;
                previous = now;
                while (segment < positions.length) {
                    const a = positions[segment - 1], b = positions[segment];
                    const distance = Cesium.Cartesian3.distance(a, b);
                    const speed = speeds[segment];
                    const remaining = (distance - travelled) / speed;
                    if (seconds < remaining) {
                        travelled += seconds * speed;
                        marker.position = Cesium.Cartesian3.lerp(a, b, travelled / distance, new Cesium.Cartesian3());
                        scene.requestRender();
                        frameId = requestAnimationFrame(advance);
                        return;
                    }
                    seconds -= remaining;
                    travelled = 0;
                    segment++;
                }
                stopPlayback?.();
            }
            frameId = requestAnimationFrame(advance);
        },
        stopSimulation: () => stopPlayback?.(),
        isDrawing: () => cancel !== undefined,
        cancelDrawing: () => cancel?.(),
        clearDrawing() { cancel?.(); removeEntities(); }
    };
}
/**
 * 3D Tiles 图层管理类
 * 优化了大倾斜摄影模型的加载性能和显示效果
 */
export class Layer3DTile {
    tilesets = new Map();
    viewer;
    constructor(viewer, optimizeViewer = true) {
        this.viewer = viewer;
        if (optimizeViewer)
            this.optimizeViewerSettings();
    }
    /**
     * 优化 Viewer 的全局设置，提升大倾斜模型性能
     */
    optimizeViewerSettings() {
        // 启用请求渲染模式，减少不必要的渲染
        // this.viewer.scene.requestRenderMode = true;
        this.viewer.scene.maximumRenderTimeChange = Infinity;
        // 优化相机设置
        this.viewer.scene.camera.percentageChanged = 0.01;
        // 启用深度测试
        this.viewer.scene.globe.depthTestAgainstTerrain = true;
        // 优化雾效，减少远处裁剪感
        this.viewer.scene.fog.enabled = true;
        this.viewer.scene.fog.density = 0.0001;
        this.viewer.scene.fog.screenSpaceErrorFactor = 2.0;
    }
    /**
     * 获取指定 ID 的 Tileset
     */
    getTileset(id) {
        return this.tilesets.get(id);
    }
    /**
     * 获取所有 Tileset
     */
    getAllTilesets() {
        return this.tilesets;
    }
    /**
     * 加载 3D Tiles 模型
     * @param id 唯一标识符
     * @param url tileset.json 的 URL
     * @param options 自定义配置选项
     * @param heightOffset 高度偏移（米）
     * @param modelMatrix 自定义模型矩阵（可选）
     * @returns Promise<Tileset>
     */
    async loadTileset(id, url, options, heightOffset, modelMatrix) {
        // 如果已存在，先移除
        if (this.tilesets.has(id)) {
            this.removeTileset(id);
        }
        // 针对大倾斜摄影模型优化的默认配置
        const defaultOptions = {
            // 屏幕空间误差 - 控制模型细节程度（值越小越精细，但性能越低）
            // 2-4: 高质量，适合近景观察
            // 8-16: 平衡性能和质量，推荐用于大场景
            maximumScreenSpaceError: 8,
            // 内存管理 - 2GB 缓存，适合大倾斜模型
            cacheBytes: 2048 * 1024 * 1024,
            // 移动时的优化
            cullRequestsWhileMoving: true,
            cullRequestsWhileMovingMultiplier: 10, // 移动时降低请求频率
            // 预加载设置 - 提前加载飞行目标区域
            preloadFlightDestinations: true,
            preloadWhenHidden: false,
            // LOD 跳级策略 - 减少裁剪感的关键配置
            skipLevelOfDetail: true,
            skipScreenSpaceErrorFactor: 2, // 降低跳级因子，减少裂缝
            skipLevels: 0, // 不跳过层级，保证连续性
            // 加载策略 - 优先加载叶子节点（最精细的模型）
            preferLeaves: false, // 大倾斜模型建议关闭，避免加载过多细节
            immediatelyLoadDesiredLevelOfDetail: false,
            loadSiblings: true, // 加载兄弟节点，减少裂缝
            // 动态屏幕空间误差 - 根据距离动态调整细节
            dynamicScreenSpaceError: true,
            dynamicScreenSpaceErrorDensity: 0.0002, // 降低密度，减少远处裁剪
            dynamicScreenSpaceErrorFactor: 2.0, // 降低因子，保持更多细节
            dynamicScreenSpaceErrorHeightFalloff: 0.5, // 高度衰减，远处保持更多细节
            // 裁剪优化
            cullWithChildrenBounds: true, // 使用子节点边界进行裁剪，更精确
            // 基础屏幕空间误差
            baseScreenSpaceError: 2048,
            // 点云优化（如果是点云数据）
            pointCloudShading: {
                attenuation: true,
                geometricErrorScale: 1.0,
                maximumAttenuation: 10,
                baseResolution: 0.05,
                eyeDomeLighting: true,
                eyeDomeLightingStrength: 1.0,
                eyeDomeLightingRadius: 1.0,
            },
            // 调试选项（生产环境建议关闭）
            debugShowBoundingVolume: false,
            debugShowContentBoundingVolume: false,
            debugShowGeometricError: false,
        };
        // 合并用户自定义配置
        const finalOptions = { ...defaultOptions, ...options };
        try {
            const tileset = await Cesium.Cesium3DTileset.fromUrl(url, finalOptions);
            if (this.viewer.isDestroyed()) {
                tileset.destroy();
                throw new Error('地图已关闭');
            }
            // 添加到场景
            this.viewer.scene.primitives.add(tileset);
            this.tilesets.set(id, tileset);
            // 应用模型变换
            if (modelMatrix) {
                tileset.modelMatrix = modelMatrix;
            }
            else if (heightOffset !== null && heightOffset !== undefined && heightOffset !== 0) {
                this.applyHeightOffset(tileset, heightOffset);
            }
            // 优化 tileset 的渲染设置
            this.optimizeTilesetRendering(tileset);
            // 监听加载进度
            this.setupProgressMonitoring(tileset, id);
            return tileset;
        }
        catch (error) {
            console.error(`加载 3D Tiles 失败 [${id}]:`, error);
            throw error;
        }
    }
    /**
     * 应用高度偏移
     */
    applyHeightOffset(tileset, heightOffset) {
        const boundingSphere = tileset.boundingSphere;
        const cartographic = Cesium.Cartographic.fromCartesian(boundingSphere.center);
        const surface = Cesium.Cartesian3.fromRadians(cartographic.longitude, cartographic.latitude, 0.0);
        const offset = Cesium.Cartesian3.fromRadians(cartographic.longitude, cartographic.latitude, heightOffset);
        const translation = Cesium.Cartesian3.subtract(offset, surface, new Cesium.Cartesian3());
        tileset.modelMatrix = Cesium.Matrix4.fromTranslation(translation);
    }
    /**
     * 优化 Tileset 的渲染设置
     */
    optimizeTilesetRendering(tileset) {
        // 等待 tileset 准备就绪
        tileset.initialTilesLoaded.addEventListener(() => {
            // 启用背面剔除，提升性能
            tileset.backFaceCulling = true;
            // 优化阴影设置
            tileset.shadows = Cesium.ShadowMode.ENABLED;
            // 设置颜色混合模式
            tileset.colorBlendMode = Cesium.Cesium3DTileColorBlendMode.HIGHLIGHT;
            tileset.colorBlendAmount = 0.5;
        });
    }
    /**
     * 设置加载进度监控
     */
    setupProgressMonitoring(tileset, id) {
        let lastProgress = 0;
        tileset.allTilesLoaded.addEventListener(() => {
            console.log(`✅ 3D Tiles [${id}] 全部加载完成`);
        });
        // 监听加载进度
        const progressInterval = setInterval(() => {
            if (tileset.isDestroyed()) {
                clearInterval(progressInterval);
                return;
            }
            const tilesLoaded = tileset.tilesLoaded;
            // 使用 statistics 获取待渲染的瓦片数
            const statistics = tileset.statistics;
            const pendingRequests = statistics ? Number(statistics.numberOfPendingRequests) : 0;
            const totalTiles = Number(tilesLoaded) + pendingRequests;
            const progress = totalTiles > 0 ? (Number(tilesLoaded) / totalTiles) * 100 : 100;
            if (Math.abs(progress - lastProgress) > 10) {
                console.log(`📊 3D Tiles [${id}] 加载进度: ${progress.toFixed(1)}%`);
                lastProgress = progress;
            }
            if (progress >= 100) {
                clearInterval(progressInterval);
            }
        }, 1000);
    }
    /**
     * 移除指定的 Tileset
     */
    removeTileset(id) {
        const tileset = this.tilesets.get(id);
        if (tileset && !tileset.isDestroyed()) {
            this.viewer.scene.primitives.remove(tileset);
            this.tilesets.delete(id);
            console.log(`🗑️ 已移除 3D Tiles [${id}]`);
            return true;
        }
        return false;
    }
    /**
     * 显示指定的 Tileset
     */
    showTileset(id) {
        const tileset = this.tilesets.get(id);
        if (tileset) {
            tileset.show = true;
            return true;
        }
        return false;
    }
    /**
     * 隐藏指定的 Tileset
     */
    hideTileset(id) {
        const tileset = this.tilesets.get(id);
        if (tileset) {
            tileset.show = false;
            return true;
        }
        return false;
    }
    /**
     * 切换 Tileset 的显示状态
     */
    toggleTileset(id) {
        const tileset = this.tilesets.get(id);
        if (tileset) {
            tileset.show = !tileset.show;
            return tileset.show;
        }
        return false;
    }
    /**
     * 飞行到指定的 Tileset
     */
    zoomToTileset(id, options) {
        const tileset = this.tilesets.get(id);
        if (tileset) {
            const defaultOffset = new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-30), tileset.boundingSphere.radius * 2);
            return this.viewer.flyTo(tileset, {
                duration: options?.duration || 2,
                offset: options?.offset || defaultOffset,
            });
        }
    }
    /**
     * 设置 Tileset 的样式
     */
    setTilesetStyle(id, style) {
        const tileset = this.tilesets.get(id);
        if (tileset) {
            tileset.style = style;
        }
    }
    /**
     * 更新 Tileset 的屏幕空间误差（动态调整质量）
     */
    updateScreenSpaceError(id, error) {
        const tileset = this.tilesets.get(id);
        if (tileset) {
            tileset.maximumScreenSpaceError = error;
        }
    }
    /**
     * 清除所有 Tilesets
     */
    clearAllTilesets() {
        this.tilesets.forEach((tileset, id) => {
            if (!tileset.isDestroyed()) {
                this.viewer.scene.primitives.remove(tileset);
                console.log(`🗑️ 已移除 3D Tiles [${id}]`);
            }
        });
        this.tilesets.clear();
    }
    /**
     * 获取 Tileset 的统计信息
     */
    getTilesetStats(id) {
        const tileset = this.tilesets.get(id);
        if (!tileset)
            return null;
        // 使用 any 类型访问内部属性
        const tilesetAny = tileset;
        const statistics = tilesetAny.statistics || {};
        return {
            id,
            url: tileset.resource.url,
            show: tileset.show,
            tilesLoaded: tileset.tilesLoaded,
            memoryUsage: (tileset.totalMemoryUsageInBytes / (1024 * 1024)).toFixed(2) + ' MB',
            boundingSphere: tileset.boundingSphere,
            maximumScreenSpaceError: tileset.maximumScreenSpaceError,
            pendingRequests: statistics.numberOfPendingRequests || 0,
            commandsLength: statistics.numberOfCommands || 0,
        };
    }
    /**
     * 销毁管理器
     */
    destroy() {
        this.clearAllTilesets();
    }
}
import { geometricSurveyLenses, getDroneProfile } from './aircraft.config.js'

/** Make the mission object consumed by exportToKmz from the same plan used in preview. */
export function planGeometricMission(route, box, { lensId = 'wide', finish = 'goHome', ...options } = {}) {
  if (route.type !== 'GEOMETRIC' || !Number.isFinite(route.takeoffPoint?.altitude)) throw Error('几何体任务需要起飞点椭球高')
  const lens = geometricSurveyLenses(route.waypointAircraftModel, route.waypointPayload).find(l => l.id === lensId)
  if (!lens) throw Error('所选负载不支持几何体镜头 ' + lensId)
  const maxSpeed = getDroneProfile(route.waypointAircraftModel).maxSpeed
  const params = { sideOverlapPct: 70, headingOverlapPct: 80, clearanceM: 20, coveragePct: 100,
    offsetDeg: 0, climb: 'vertical', direction: 'horizontal', startPosition: 'bottom', includeTop: false,
    speedMps: maxSpeed, transitSpeedMps: Math.min(15, maxSpeed), ...options, takeoff: route.takeoffPoint, lens }
  const gsd = params.surfaceDistanceM === undefined ? params.gsdCm ?? 1 : params.surfaceDistanceM / geometricMetersPerGsd(lens)
  const pixels = params.direction === 'vertical' ? lens.imageHeightPx : lens.imageWidthPx
  const limit = Math.min(maxSpeed, gsd / 100 * pixels * (1 - params.headingOverlapPct / 100) / lens.minShootIntervalSec)
  params.speedMps = Math.min(params.speedMps, Math.floor(limit * 10 + 1e-8) / 10 || limit)
  const plan = planGeometricRoute(box, params)
  const mission = { base: box.baseCorners, takeoff: params.takeoff, plan, lensId, finish,
    clearance: params.clearanceM, coverage: params.coveragePct, offset: params.offsetDeg, climb: params.climb,
    direction: params.direction, startPosition: params.startPosition, includeTop: params.includeTop,
    side: params.sideOverlapPct, forward: params.headingOverlapPct }
  return { ...route, geometricImport: undefined, geometricMission: mission }
}
