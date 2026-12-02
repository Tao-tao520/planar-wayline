import { Cesium } from './cesiumRuntime.js'
import { createInclinedAxes } from './core/inclinedAxes.js';
import { addGeometricRouteTube } from './core/geometricRouteTube.js';
import { createTakeoffMarker } from './core/cesiumTakeoffMarker.js';
export const inclinedDefaults = {
    distance: 41.3, side: 70, forward: 80, speed: 1.2, transitSpeed: 15,
    clearance: 20, vertical: false, flip: false, climb: 'vertical',
    shooting: 'time', finish: 'goHome',
    east: 0, north: 0, up: 0, x: 0, y: 0, z: 0
};
export function inclinedGsdFactor(c) {
    return 100 * Math.max(c.sensorWidthMm / c.imageWidthPx, c.sensorHeightMm / c.imageHeightPx) / c.focalLengthMm;
}
export function slopeCaptureSpacing(p) {
    const footprint = (camera, horizontal) => p.distance * (horizontal ? camera.sensorWidthMm : camera.sensorHeightMm) / camera.focalLengthMm;
    const across = Math.min(...p.cameras.map(camera => footprint(camera, p.vertical)));
    const along = Math.min(...p.cameras.map(camera => footprint(camera, !p.vertical)));
    return { spacing: across * (1 - p.side / 100), photo: along * (1 - p.forward / 100) };
}
function geographic(point) {
    const location = Cesium.Cartographic.fromCartesian(point);
    return { lng: Cesium.Math.toDegrees(location.longitude), lat: Cesium.Math.toDegrees(location.latitude), altitude: location.height };
}
/** 四角按边界顺序输入。局部米制坐标以测面中心为原点。 */
export function planInclinedRoute(vertices, home, p) {
    const V = Cesium.Cartesian3, M = Cesium.Matrix4, R = Cesium.Matrix3;
    const sub = (a, b) => V.subtract(a, b, new V());
    const sum = (a, b) => V.add(a, b, new V());
    const mul = (a, s) => V.multiplyByScalar(a, s, new V());
    const cross = (a, b) => V.cross(a, b, new V());
    const unit = (a) => V.normalize(a, new V());
    if (vertices.length !== 4 || !p.cameras.length || ![p.distance, p.speed, p.transitSpeed, p.clearance].every(v => Number.isFinite(v) && v > 0)
        || ![p.side, p.forward].every(v => Number.isFinite(v) && v >= 0 && v < 100))
        throw Error('请检查测面四角、距离、速度、高度和重叠率');
    const center = mul(vertices.reduce(sum, new V()), 0.25);
    const frame = Cesium.Transforms.eastNorthUpToFixedFrame(center);
    const inv = M.inverseTransformation(frame, new M());
    const local = (a) => M.multiplyByPoint(inv, a, new V());
    const translation = new V(p.x, p.y, p.z);
    if (![p.x, p.y, p.z].every(Number.isFinite))
        throw Error('请输入有效的测面平移量');
    const world = (a) => M.multiplyByPoint(frame, sum(a, translation), new V());
    const raw = vertices.map(local);
    const normal = cross(sub(raw[2], raw[0]), sub(raw[3], raw[1]));
    if (V.magnitude(normal) < 0.01)
        throw Error('请沿同一测面依次选择四个不同的角');
    const n0 = unit(normal);
    const rotation = R.multiply(R.fromRotationZ(p.up * Math.PI / 180), R.multiply(R.fromRotationY(p.north * Math.PI / 180), R.fromRotationX(p.east * Math.PI / 180), new R()), new R());
    const rotate = (a) => R.multiplyByVector(rotation, a, new V());
    const face = raw.map(v => rotate(sub(v, mul(n0, V.dot(v, n0)))));
    const n = rotate(n0);
    for (let i = 0; i < 4; i++) {
        const a = face[i], b = face[(i + 1) % 4], c = face[(i + 2) % 4];
        if (V.dot(cross(sub(b, a), sub(c, b)), n) <= 0.001)
            throw Error('测面须为按边界顺序选取的凸四边形');
    }
    const horizontal = cross(V.UNIT_Z, n);
    // 近水平面以首边作为本地预览参考方向。
    const h = unit(V.magnitude(horizontal) < 1e-6 ? sub(face[1], face[0]) : horizontal);
    const slope = unit(cross(n, h));
    const t = p.vertical ? slope : h, u = p.vertical ? h : slope;
    const { spacing, photo } = slopeCaptureSpacing(p);
    if (!Number.isFinite(spacing) || spacing <= 0 || !Number.isFinite(photo) || photo <= 0)
        throw Error('镜头画幅或重叠率无效');
    const speed = Math.min(p.speed, photo / Math.max(...p.cameras.map(camera => camera.minShootIntervalSec)));
    const bs = face.map(v => V.dot(v, u)), low = Math.min(...bs), span = Math.max(...bs) - low;
    const count = Math.max(1, Math.floor(span / spacing));
    if (count > 10000)
        throw Error('航带过密，请检查距离与重叠率');
    const side = (p.flip ? -1 : 1) * (V.dot(n, sub(local(home), translation)) < 0 ? -1 : 1);
    const offset = mul(n, p.distance * side);
    const look = mul(n, -side);
    const heading = Cesium.Math.toDegrees(Math.atan2(look.x, look.y));
    const pitch = Cesium.Math.toDegrees(Math.atan2(look.z, Math.hypot(look.x, look.y)));
    const strips = [];
    for (let i = 0; i < count; i++) {
        const b = low + (span - (count - 1) * spacing) / 2 + i * spacing;
        const along = [];
        for (let j = 0; j < 4; j++) {
            const k = (j + 1) % 4;
            if ((bs[j] <= b && bs[k] > b) || (bs[k] <= b && bs[j] > b)) {
                const f = (b - bs[j]) / (bs[k] - bs[j]);
                along.push(V.dot(sum(face[j], mul(sub(face[k], face[j]), f)), t));
            }
        }
        if (along.length !== 2)
            throw Error('测面裁切失败，请重新选择四角');
        strips.push(along.sort((a, b) => a - b).map(a => world(sum(offset, sum(mul(t, a), mul(u, b))))));
    }
    const heightOf = (point) => local(point).z;
    const distanceToHome = (point) => V.distance(point, home);
    const firstEndpoint = (row) => p.vertical
        ? (heightOf(row[1]) < heightOf(row[0]) ? row[1] : row[0])
        : (distanceToHome(row[1]) < distanceToHome(row[0]) ? row[1] : row[0]);
    const firstRow = strips[0];
    const lastRow = strips[count - 1];
    // 水平铺线从最低层开始。垂直铺线从较近一侧的低端向上开始。
    const entryOrder = (row) => p.vertical
        ? distanceToHome(firstEndpoint(row))
        : (heightOf(row[0]) + heightOf(row[1])) / 2;
    if (entryOrder(lastRow) < entryOrder(firstRow))
        strips.reverse();
    const reverseFirst = firstEndpoint(strips[0]) === strips[0][1];
    strips.forEach((row, i) => { if (Boolean(i % 2) !== reverseFirst)
        row.reverse(); });
    const scan = [];
    for (const [i, row] of strips.entries()) {
        const [start, end] = row;
        scan.push(start, end);
        const next = strips[i + 1];
        if (!next)
            continue;
        // 半椭圆端部向航带外侧延伸，保持两端切线与往返航带平行。
        const outward = unit(sub(end, start));
        const delta = sub(next[0], end);
        for (let j = 1; j < 12; j++) {
            const angle = Math.PI * j / 12;
            scan.push(sum(end, sum(mul(delta, (1 - Math.cos(angle)) / 2), mul(outward, spacing * Math.sin(angle) / 2))));
        }
    }
    const homeUp = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(home);
    const first = scan[0];
    const firstHeight = V.dot(sub(first, home), homeUp);
    const entryHeight = p.climb === 'vertical' ? Math.max(p.clearance, firstHeight) : p.clearance;
    const raised = sum(home, mul(homeUp, entryHeight));
    const aboveFirst = sum(first, mul(homeUp, entryHeight - firstHeight));
    const entry = [home, raised];
    if (entryHeight > firstHeight)
        entry.push(aboveFirst);
    const path = [...entry, ...scan];
    const length = (pts) => pts.slice(1).reduce((acc, v, i) => acc + V.distance(pts[i], v), 0);
    const distance = length(path), scanLength = length(scan);
    const movedFrame = M.setTranslation(frame, world(new V()), new M());
    const surface = face.map(world);
    const interval = photo / speed;
    const executionPoints = strips.flat();
    const executionDistance = length(executionPoints);
    const turnDamping = executionPoints.map((point, index) => {
        const previous = executionPoints[index - 1];
        const next = executionPoints[index + 1];
        return previous && next ? Math.min(4.99, V.distance(previous, point) / 3, V.distance(point, next) / 3) : 0;
    });
    const mission = {
        origin: geographic(home), face: (side > 0 ? surface : [...surface].reverse()).map(geographic),
        points: executionPoints.map(geographic), turnDamping,
        lensIds: p.cameras.map(camera => camera.id), surfaceDistance: p.distance,
        speed, transitSpeed: p.transitSpeed, clearance: p.clearance,
        finish: p.finish, climb: p.climb === 'inclined' ? 'inclined' : 'vertical',
        sideOverlap: p.side, forwardOverlap: p.forward, direction: p.vertical ? 90 : 0,
        shooting: p.shooting, interval, photoSpacing: photo, heading, pitch,
        executionDistance, executionDuration: executionDistance / speed,
    };
    return { face: surface, frame: movedFrame, path, strips, spacing, interval, photo, mission,
        count, area: V.magnitude(normal) / 2, distance, duration: scanLength / speed + (distance - scanLength) / p.transitSpeed,
        photos: (1 + Math.floor(scanLength / photo)) * p.cameras.length };
}
export function inclinedRectangle(a, b, angle, width) {
    const V = Cesium.Cartesian3;
    const axis = V.normalize(V.subtract(b, a, new V()), new V());
    const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(a);
    let across = V.cross(axis, up, new V());
    if (V.magnitude(across) < 1e-6)
        across = V.cross(axis, V.mostOrthogonalAxis(axis, new V()), across);
    V.normalize(across, across);
    const raised = V.cross(across, axis, new V());
    const offset = V.add(V.multiplyByScalar(raised, width * Math.cos(angle), new V()), V.multiplyByScalar(across, width * Math.sin(angle), new V()), new V());
    return [a, b, V.add(b, offset, new V()), V.add(a, offset, new V())];
}
export function useInclined(viewer) {
    const axes = createInclinedAxes(viewer);
    const scene = viewer.scene;
    const entities = [];
    let disposeTube;
    function clear() {
        axes.setFrame();
        disposeTube?.();
        disposeTube = undefined;
        entities.splice(0).forEach(e => viewer.entities.remove(e));
        scene.requestRender();
    }
    function add(options) { const e = viewer.entities.add(options); entities.push(e); return e; }
    function mark(position, text) {
        add({ position, point: { pixelSize: 7, color: Cesium.Color.WHITE }, label: { text, font: '13px sans-serif', showBackground: true, pixelOffset: new Cesium.Cartesian2(0, -16) } });
    }
    function markTakeoff(home) {
        const { longitude, latitude, height } = Cesium.Cartographic.fromCartesian(home);
        const position = Cesium.Cartesian3.fromRadians(longitude, latitude, height + 5);
        add(createTakeoffMarker(Cesium, position, true));
        scene.requestRender();
    }
    let draftEntity;
    function drawDraft(face, label) {
        if (!draftEntity || !viewer.entities.contains(draftEntity)) {
            draftEntity = add({
                polygon: { perPositionHeight: true, material: Cesium.Color.DODGERBLUE.withAlpha(.25) },
                polyline: { width: 3, arcType: Cesium.ArcType.NONE, material: Cesium.Color.DODGERBLUE },
                label: { font: '14px sans-serif', showBackground: true, pixelOffset: new Cesium.Cartesian2(12, -16) }
            });
        }
        draftEntity.position = face[2];
        draftEntity.label.text = label;
        draftEntity.polygon.hierarchy = new Cesium.PolygonHierarchy(face);
        draftEntity.polyline.positions = [...face, face[0]];
        scene.requestRender();
    }
    function render(vertices, home, p) {
        const route = planInclinedRoute(vertices, home, p);
        clear();
        markTakeoff(home);
        add({ polygon: { hierarchy: route.face, perPositionHeight: true, material: Cesium.Color.DODGERBLUE.withAlpha(.22) },
            polyline: { positions: [...route.face, route.face[0]], width: 3, arcType: Cesium.ArcType.NONE, material: Cesium.Color.DODGERBLUE } });
        axes.setFrame(route.frame);
        mark(route.strips[0][0], 'S');
        disposeTube = addGeometricRouteTube(scene, route.path, 0.6 * Math.min(.24, route.spacing * .14), 1);
        return route;
    }
    return { mark, markTakeoff, clear, render, drawDraft, axes, dispose() { clear(); axes.destroy(); } };
}
import { slopeLenses, getDroneProfile } from './aircraft.config.js'

/** Vertices and the takeoff point use longitude, latitude and WGS84 ellipsoid metres. */
export function planSlopeRoute(route, vertices, { lensIds = ['wide'], ...options } = {}) {
  if (route.type !== 'SLOPE' || !route.takeoffPoint) throw Error('斜面任务需要起飞点')
  const available = slopeLenses(route.waypointAircraftModel, route.waypointPayload)
  const cameras = lensIds.map(id => {
    const lens = available.find(l => l.id === id)
    if (!lens) throw Error('所选负载不支持斜面镜头 ' + id)
    return lens
  })
  const world = ({ lng, lat, altitude }) => {
    if (![lng, lat, altitude].every(Number.isFinite)) throw Error('斜面坐标需要有效的经纬度和椭球高')
    return Cesium.Cartesian3.fromDegrees(lng, lat, altitude)
  }
  if (!cameras.length) throw Error('至少选择一个镜头')
  const maxSpeed = getDroneProfile(route.waypointAircraftModel).maxSpeed
  const params = { ...inclinedDefaults, distance: 1 / inclinedGsdFactor(cameras[0]), speed: maxSpeed, ...options, cameras }
  const { photo } = slopeCaptureSpacing(params)
  const limit = Math.min(maxSpeed, photo / Math.max(...cameras.map(lens => lens.minShootIntervalSec)))
  params.speed = Math.min(params.speed, Math.floor(limit * 10 + 1e-8) / 10 || limit)
  const plan = planInclinedRoute(vertices.map(world), world(route.takeoffPoint), params)
  return { ...route, slopeMission: plan.mission }
}
