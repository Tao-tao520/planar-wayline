import { getAircraftModelByDjiEnum, MATRICE_400_PAYLOADS } from '../aircraft.config.js';
import { createLocalProjection } from './enu.js';
import { polygonArea } from './polygon.js';
import { geometricSurveyLenses, supportsSpatialSurvey } from '../aircraft.config.js';
export const geometricOriginalArchives = new WeakMap();
function children(node, name) {
    return Array.from(node?.children ?? []).filter(element => element.localName === name);
}
function child(node, name) {
    return children(node, name)[0];
}
function value(node, name) {
    return child(node, name)?.textContent?.trim() ?? '';
}
function numeric(raw) {
    return raw.trim() ? Number(raw) : NaN;
}
function number(node, key, min, fallback, max = Infinity) {
    const raw = value(node, key);
    const result = raw ? numeric(raw) : fallback ?? NaN;
    if (!Number.isFinite(result) || result < min || result > max)
        throw new Error(`几何体 KMZ 字段无效：${key}`);
    return result;
}
function point(lng, lat, altitude) {
    if (!Number.isFinite(lng) || Math.abs(lng) > 180 || !Number.isFinite(lat) || Math.abs(lat) >= 90 ||
        !Number.isFinite(altitude))
        throw new Error('几何体 KMZ 包含无效的坐标或高度');
    return { lng, lat, altitude };
}
export function parseGeometricKmz(templateXml, executionXml, name) {
    const parser = new DOMParser();
    const template = child(parser.parseFromString(templateXml, 'application/xml').documentElement, 'Document');
    const folder = children(template, 'Folder').find(item => value(item, 'templateType') === 'mappingPrism');
    if (!folder)
        return null;
    const execution = child(parser.parseFromString(executionXml, 'application/xml').documentElement, 'Document');
    const flight = children(execution, 'Folder').filter(item => value(item, 'templateId') === value(folder, 'templateId'));
    if (flight.length !== 1 || value(flight[0], 'executeHeightMode') !== 'WGS84') {
        throw new Error('几何体 KMZ 需包含一条对应的 WGS84 执行航线');
    }
    const mission = child(template, 'missionConfig');
    const drone = child(mission, 'droneInfo');
    const model = getAircraftModelByDjiEnum(numeric(value(drone, 'droneEnumValue')), numeric(value(drone, 'droneSubEnumValue') || '0'));
    if (!model || !supportsSpatialSurvey(model))
        throw new Error('此 KMZ 的几何体航线机型尚未适配');
    const payloadInfo = child(mission, 'payloadInfo');
    const payload = model === 'Matrice 400' ? MATRICE_400_PAYLOADS.find(item => item.code === numeric(value(payloadInfo, 'payloadEnumValue')) && item.sub === numeric(value(payloadInfo, 'payloadSubEnumValue')))?.id : undefined;
    if (model === 'Matrice 400' && !payload)
        throw new Error('此 KMZ 的几何体航线载荷尚未适配');
    const formats = value(child(folder, 'payloadParam'), 'imageFormat').split(',').map(format => format.trim());
    const availableLenses = geometricSurveyLenses(model, payload);
    const lenses = formats.map(format => availableLenses.find(camera => camera.id === format || camera.wpmlLensIndex === format));
    const lens = lenses[0];
    if (!lens || lenses.some(camera => !camera))
        throw new Error('此 KMZ 的几何体航线镜头尚未适配');
    const lensIds = [...new Set(lenses.map(camera => camera.id))];
    const surveys = children(folder, 'Placemark');
    const survey = surveys[0];
    const ring = child(child(child(survey, 'Polygon'), 'outerBoundaryIs'), 'LinearRing');
    const base = value(ring, 'coordinates').split(/\s+/).map(tuple => {
        const [lng, lat, altitude] = tuple.split(',').map(numeric);
        return point(lng, lat, altitude);
    });
    const closingPoint = base[base.length - 1];
    if (base.length > 3 && base[0].lng === closingPoint.lng && base[0].lat === closingPoint.lat)
        base.pop();
    if (surveys.length !== 1 || base.length < 3 || base.some(p => Math.abs(p.altitude - base[0].altitude) > 0.01)) {
        throw new Error('几何体 KMZ 的测区底面无效');
    }
    const height = number(survey, 'height', 0.01);
    const refPoint = value(mission, 'takeOffRefPoint');
    const [lat, lng, altitude] = refPoint.split(',').map(numeric);
    const takeoff = refPoint ? point(lng, lat, altitude) : undefined;
    const speed = number(folder, 'autoFlightSpeed', 0.01);
    const marks = children(flight[0], 'Placemark').map(mark => ({ mark, index: number(mark, 'index', 0) }))
        .sort((a, b) => a.index - b.index);
    if (marks.length < 2 || marks.some(({ index }, i) => index !== i))
        throw new Error('几何体 KMZ 执行航点缺失或编号不连续');
    const points = marks.map(({ mark }) => {
        const [lng, lat] = value(child(mark, 'Point'), 'coordinates').split(',').map(numeric);
        const heading = numeric(value(child(mark, 'waypointHeadingParam'), 'waypointHeadingAngle'));
        return { ...point(lng, lat, number(mark, 'executeHeight', -Infinity)),
            speed: number(mark, 'waypointSpeed', 0.01, speed), heading: Number.isFinite(heading) ? heading : undefined };
    });
    const projection = createLocalProjection(base[0]);
    const footprint = base.map(p => projection.toLocal(p));
    const perimeter = footprint.reduce((sum, p, i) => {
        const next = footprint[(i + 1) % footprint.length];
        return sum + Math.hypot(p.x - next.x, p.y - next.y);
    }, 0);
    const topArea = polygonArea(footprint);
    if (topArea <= 0)
        throw new Error('几何体 KMZ 的测区面积无效');
    const coverage = number(survey, 'scanExtent', 0.01, 100, 100);
    const includeTop = value(survey, 'shootTopFaceEnable') === '1';
    const distanceM = number(flight[0], 'distance', 0);
    const durationSec = number(flight[0], 'duration', 0);
    const shootType = value(survey, 'shootType') === 'distance' ? 'distance' : 'time';
    const groups = marks.flatMap(({ mark }) => children(mark, 'actionGroup'));
    const capture = groups.flatMap(group => children(group, 'action').flatMap(action => {
        const func = value(action, 'actionActuatorFunc');
        if (func !== 'startTimeLapse' && func !== 'startDistanceLapse')
            return [];
        return [{ group, interval: numeric(value(child(action, 'actionActuatorFuncParam'), 'minShootInterval')) }];
    }));
    for (const group of groups) {
        const trigger = child(group, 'actionTrigger');
        if (value(trigger, 'actionTriggerType') === 'multipleDistance' &&
            children(group, 'action').some(action => value(action, 'actionActuatorFunc') === 'takePhoto')) {
            capture.push({ group, interval: numeric(value(trigger, 'actionTriggerParam')) });
        }
    }
    const uniformCapture = capture.length === 1 && value(capture[0].group, 'actionGroupStartIndex') === '0'
        && numeric(value(capture[0].group, 'actionGroupEndIndex')) === points.length - 1;
    const shootInterval = uniformCapture && capture[0].interval > 0 ? capture[0].interval : undefined;
    const finish = value(mission, 'finishAction');
    const trajectoryType = value(survey, 'trajectoryType');
    if (!['horiz', 'vert', 'vertical'].includes(trajectoryType))
        throw new Error('此 KMZ 的几何体航线方向尚未适配');
    const geometricImport = {
        base, height, points, lensId: lens.id, ...(lensIds.length > 1 ? { lensIds } : {}),
        speed, coverage, includeTop, distanceM, durationSec, shootType, shootInterval,
        photos: shootInterval ? 1 + Math.floor((shootType === 'time' ? durationSec : distanceM) / shootInterval) : undefined,
        surfaceDistance: number(child(folder, 'waylineCoordinateSysParam'), 'globalShootHeight', 0.01),
        transitSpeed: number(mission, 'globalTransitionalSpeed', 0.01),
        clearance: number(mission, 'takeOffSecurityHeight', 0),
        climb: value(mission, 'flyToWaylineMode') === 'pointToPoint' ? 'inclined' : 'vertical',
        direction: trajectoryType === 'horiz' ? 'horizontal' : 'vertical',
        startPosition: value(survey, 'startPositionType') === 'top' ? 'top' : 'bottom',
        finish: finish === 'noAction' || finish === 'autoLand' || finish === 'gotoFirstWaypoint' ? finish : 'goHome',
        side: number(child(survey, 'overlap'), 'orthoCameraOverlapW', 0, undefined, 100),
        forward: number(child(survey, 'overlap'), 'orthoCameraOverlapH', 0, undefined, 100),
        offset: number(survey, 'scanOffset', -360, 0, 360),
        areaM2: perimeter * height * coverage / 100 + (includeTop ? topArea : 0),
    };
    return {
        name, type: 'GEOMETRIC', waypoints: [], geometricImport, waypointAircraftModel: model, waypointPayload: payload,
        takeoffPoint: takeoff && { ...takeoff, altitudeDatum: 'WGS84', elevationSource: 'DJI_IMPORT' },
        estimatedDistance: distanceM, estimatedTime: durationSec, estimatedPhotoCount: geometricImport.photos,
    };
}
