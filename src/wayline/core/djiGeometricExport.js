import JSZip from 'jszip';
import { getAircraftProfile } from '../aircraft.config.js';
import { geometricOriginalArchives } from './djiGeometricImport.js';
import { createLocalProjection } from './enu.js';
import { getDroneProfile } from '../aircraft.config.js';
import { geometricSurveyLenses, spatialSurveyPayload, supportsSpatialSurvey } from '../aircraft.config.js';
const kmzType = 'application/vnd.google-earth.kmz';
const tag = (name, value) => `<wpml:${name}>${value}</wpml:${name}>`;
const tags = (values) => Object.entries(values).map(([name, value]) => tag(name, value)).join('');
const document = (config, folder) => `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="http://www.dji.com/wpmz/1.0.6">
<Document>${config}<Folder>${folder}</Folder></Document>
</kml>`;
function action(id, func, params) {
    return tag('action', tags({ actionId: id, actionActuatorFunc: func, actionActuatorFuncParam: tags(params) }));
}
function gimbal(pitch, payloadPositionIndex, initialize = false) {
    return action(0, 'gimbalRotate', {
        gimbalHeadingYawBase: 'aircraft', gimbalRotateMode: 'absoluteAngle',
        gimbalPitchRotateEnable: 1, gimbalPitchRotateAngle: pitch, gimbalRollRotateEnable: 0, gimbalRollRotateAngle: 0,
        gimbalYawRotateEnable: Number(initialize), gimbalYawRotateAngle: 0, gimbalRotateTimeEnable: 0,
        gimbalRotateTime: 10, payloadPositionIndex,
    });
}
function execution(mission, payloadPositionIndex, format) {
    const { plan } = mission;
    const project = createLocalProjection(mission.base[0]);
    const timed = plan.shootType === 'time';
    const points = [];
    function segmentLength(a, b) {
        const p = project.toLocal(a), q = project.toLocal(b);
        return Math.hypot(p.x - q.x, p.y - q.y, a.ellipsoidHeightM - b.ellipsoidHeightM);
    }
    for (const point of plan.waypoints) {
        if (!Number.isFinite(point.lng) || Math.abs(point.lng) > 180 || !Number.isFinite(point.lat) || Math.abs(point.lat) >= 90 ||
            !Number.isFinite(point.ellipsoidHeightM) || !Number.isFinite(point.headingDeg))
            throw new Error('执行航点的坐标、高度或航向无效。');
        const previous = points[points.length - 1];
        if (!previous || segmentLength(previous, point) >= 0.001)
            points.push(point);
    }
    if (points.length < 2 || points.length > 65536)
        throw new Error('执行航点数量超限，请调整测区或拍摄距离。');
    const groupAt = new Map();
    let groupId = 0;
    function addGroup(start, end, trigger, actions, interval) {
        const xml = tag('actionGroup', tags({
            actionGroupId: groupId++, actionGroupStartIndex: start, actionGroupEndIndex: end, actionGroupMode: 'sequence',
            actionTrigger: tag('actionTriggerType', trigger) + (interval === undefined ? '' : tag('actionTriggerParam', interval)),
        }) + actions);
        groupAt.set(start, (groupAt.get(start) ?? '') + xml);
    }
    const capture = { payloadPositionIndex, useGlobalPayloadLensIndex: 0, payloadLensIndex: format };
    const section = (point) => point.layer === -2 ? 'transit' : point.layer === -1 ? 'top' : 'side';
    let start = 0;
    while (start < points.length) {
        const kind = section(points[start]);
        let end = start;
        while (end + 1 < points.length && section(points[end + 1]) === kind)
            end++;
        if (kind !== 'transit' && end > start) {
            const pitch = kind === 'top' ? -90 : 0;
            const spacing = kind === 'top' ? plan.topPhotoSpacingM : plan.photoSpacingM;
            const speed = kind === 'top' ? plan.topSpeed : plan.sideSpeed;
            if (timed) {
                addGroup(start, end, 'betweenAdjacentPoints', gimbal(pitch, payloadPositionIndex) +
                    action(1, 'startTimeLapse', { ...capture, minShootInterval: spacing / speed }));
                addGroup(end, end, 'reachPoint', action(0, 'stopTimeLapse', { payloadPositionIndex }));
            }
            else {
                addGroup(start, end, 'betweenAdjacentPoints', gimbal(pitch, payloadPositionIndex));
                addGroup(start, end, 'multipleDistance', action(0, 'takePhoto', capture), spacing);
            }
        }
        start = end + 1;
    }
    let distance = 0;
    let duration = 0;
    const placemarks = points.map((point, index) => {
        const kind = section(point);
        const pitch = kind === 'top' ? -90 : 0;
        const waypointSpeed = kind === 'transit' || (index > 0 && section(points[index - 1]) === 'transit')
            ? plan.transitSpeed : kind === 'top' ? plan.topSpeed : plan.sideSpeed;
        if (index) {
            const length = segmentLength(points[index - 1], point);
            distance += length;
            duration += length / waypointSpeed;
        }
        const waypointHeadingAngle = ((point.headingDeg % 360 + 540) % 360) - 180;
        const stop = index === 0 || index === points.length - 1 || kind === 'transit' ||
            section(points[index + 1]) !== kind || section(points[index - 1]) !== kind;
        return `<Placemark><Point><coordinates>${point.lng},${point.lat}</coordinates></Point>${tags({
            index, executeHeight: point.ellipsoidHeightM, waypointSpeed,
            waypointHeadingParam: tags({ waypointHeadingMode: 'smoothTransition', waypointHeadingAngle,
                waypointPoiPoint: '0,0,0', waypointHeadingAngleEnable: 1, waypointHeadingPathMode: 'followBadArc', waypointHeadingPoiIndex: 0 }),
            waypointTurnParam: tags({
                waypointTurnMode: stop ? 'toPointAndStopWithDiscontinuityCurvature' : 'toPointAndPassWithContinuityCurvature',
                waypointTurnDampingDist: 0,
            }),
            useStraightLine: 1, waypointGimbalHeadingParam: tags({ waypointGimbalPitchAngle: pitch, waypointGimbalYawAngle: 0 }),
            isRisky: 0, waypointWorkType: 0,
        })}${groupAt.get(index) ?? ''}</Placemark>`;
    }).join('');
    const pitch = section(points[0]) === 'top' ? -90 : 0;
    return tags({ templateId: 0, executeHeightMode: 'WGS84', waylineId: 0, distance, duration, autoFlightSpeed: plan.sideSpeed,
        startActionGroup: gimbal(pitch, payloadPositionIndex, true) + action(1, 'hover', { hoverTime: 0.5 }),
        realTimeFollowSurfaceByFov: 0,
    }) + placemarks;
}
export async function exportGeometricKmz(route) {
    if (route.geometricImport) {
        const original = geometricOriginalArchives.get(route.geometricImport);
        if (!original)
            throw new Error('当前会话缺少原始几何体 KMZ，请重新导入后导出。');
        return new Blob([original], { type: kmzType });
    }
    const mission = route.geometricMission;
    if (!mission)
        throw new Error('请先设置参考起飞点并完成几何体测区绘制。');
    const { plan, takeoff } = mission;
    if (plan.deformed)
        throw new Error('DJI 几何体 KMZ 仅支持平顶直壁测区，请重新绘制测区后再导出。');
    const model = route.waypointAircraftModel;
    const aircraft = model && getAircraftProfile(model);
    const profile = model && getDroneProfile(model);
    const payload = model && spatialSurveyPayload(model, route.waypointPayload);
    const lens = model && geometricSurveyLenses(model, route.waypointPayload).find(item => item.id === mission.lensId);
    if (!model || !aircraft || !profile || !payload || !lens || !supportsSpatialSurvey(model)) {
        throw new Error('所选机型、载荷或镜头尚未适配几何体航线导出。');
    }
    if (mission.base.length < 3 || ![takeoff, ...mission.base].every(p => Number.isFinite(p.lng) && Math.abs(p.lng) <= 180 && Number.isFinite(p.lat) && Math.abs(p.lat) < 90 &&
        Number.isFinite(p.altitude)) || ![plan.sideSpeed, plan.topSpeed, plan.transitSpeed, plan.surfaceDistanceM,
        plan.photoSpacingM, plan.topPhotoSpacingM, plan.topEllipsoidM - plan.bottomEllipsoidM].every(n => Number.isFinite(n) && n > 0)
        || Math.max(plan.sideSpeed, plan.topSpeed) > profile.maxSpeed || plan.transitSpeed > Math.min(15, profile.maxSpeed)) {
        throw new Error('几何体测区、起飞点或速度参数无效，请检查航线设置。');
    }
    const format = lens.wpmlLensIndex || 'wide';
    const payloadPositionIndex = payload.payloadPositionIndex;
    const highestPoint = plan.waypoints.reduce((highest, point) => Math.max(highest, point.ellipsoidHeightM), plan.topEllipsoidM);
    const globalRTHHeight = Math.max(100, Math.ceil(highestPoint - takeoff.altitude + mission.clearance));
    if (!Number.isFinite(globalRTHHeight) || globalRTHHeight > 1500)
        throw new Error('返航高度超过 DJI KMZ 支持的 1500 米。');
    const config = (reference) => tag('missionConfig', tags({
        flyToWaylineMode: mission.climb === 'inclined' ? 'pointToPoint' : 'safely',
        finishAction: mission.finish, exitOnRCLost: 'goContinue', executeRCLostAction: 'goBack',
        takeOffSecurityHeight: mission.clearance,
        ...(reference ? { takeOffRefPoint: `${takeoff.lat},${takeoff.lng},${takeoff.altitude}`,
            takeOffRefPointYaw: 0, takeOffRefPointAGLHeight: 0 } : {}),
        globalTransitionalSpeed: plan.transitSpeed, globalRTHHeight,
        droneInfo: tags({ droneEnumValue: aircraft.droneEnumValue, droneSubEnumValue: aircraft.droneSubEnumValue }),
        waylineAvoidLimitAreaMode: 0,
        payloadInfo: tags({ payloadEnumValue: payload.djiPayloadEnumValue,
            payloadSubEnumValue: lens.djiPayloadSubEnumValue ?? payload.djiPayloadSubEnumValue, payloadPositionIndex }),
    }));
    // Match the mappingPrism samples: the polygon tuples store WGS84 heights, while
    // globalShootHeight is the distance to the photographed surface.
    // Use literal spaces between tuples so the boundary survives newline stripping during import.
    const ring = mission.base.map(p => `${p.lng},${p.lat},${plan.bottomEllipsoidM}`).join(' ');
    const template = document(config(true), tags({
        templateType: 'mappingPrism', templateId: 0,
        waylineCoordinateSysParam: tags({ coordinateMode: 'WGS84', heightMode: 'EGM96', globalShootHeight: plan.surfaceDistanceM }),
        autoFlightSpeed: plan.sideSpeed,
        payloadParam: tags({ payloadPositionIndex, focusMode: 'firstPoint', meteringMode: 'average',
            returnMode: 'singleReturnStrongest', samplingRate: 240000, scanningMode: 'repetitive', imageFormat: format, photoSize: 'default_l' }),
    }) + `<Placemark>${tags({
        shootTopFaceEnable: Number(mission.includeTop), shootType: plan.shootType,
        trajectoryType: mission.direction === 'vertical' ? 'vert' : 'horiz', startPositionType: mission.startPosition,
        overlap: tags({ orthoCameraOverlapH: mission.forward, orthoCameraOverlapW: mission.side }),
    })}<Polygon><outerBoundaryIs><LinearRing><coordinates>${ring}</coordinates></LinearRing></outerBoundaryIs></Polygon>${tags({
        height: plan.topEllipsoidM - plan.bottomEllipsoidM, topFaceFlightSpeed: plan.topSpeed,
        scanExtent: mission.coverage, scanOffset: mission.offset,
    })}</Placemark>`);
    const zip = new JSZip();
    zip.file('wpmz/template.kml', template);
    zip.file('wpmz/waylines.wpml', document(config(false), execution(mission, payloadPositionIndex, format)));
    return new Blob([await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })], { type: kmzType });
}
