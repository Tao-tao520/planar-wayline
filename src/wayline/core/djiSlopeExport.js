import JSZip from 'jszip';
import { getAircraftProfile } from '../aircraft.config.js';
import { getDroneProfile } from '../aircraft.config.js';
import { slopeLenses } from '../aircraft.config.js';
import { spatialSurveyPayload } from '../aircraft.config.js';
function field(name, value) {
    return `<wpml:${name}>${value}</wpml:${name}>`;
}
function fields(values) {
    return Object.entries(values).map(([name, value]) => field(name, value)).join('');
}
function document(config, folder) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="http://www.dji.com/wpmz/1.0.6">
  <Document>${config}<Folder>${folder}</Folder></Document>
</kml>`;
}
function validCoordinate(point) {
    return Number.isFinite(point.lng) && Math.abs(point.lng) <= 180
        && Number.isFinite(point.lat) && Math.abs(point.lat) <= 90 && Number.isFinite(point.altitude);
}
function validateMission(mission) {
    if (!mission)
        throw new Error('请设置参考起飞点并完成斜面绘制，再导出 DJI KMZ。');
    if (mission.face.length !== 4 || mission.points.length < 2 || mission.points.length > 65535
        || mission.turnDamping.length !== mission.points.length
        || !mission.turnDamping.every(value => Number.isFinite(value) && value >= 0)
        || ![mission.origin, ...mission.face, ...mission.points].every(validCoordinate)
        || ![mission.surfaceDistance, mission.speed, mission.transitSpeed, mission.clearance, mission.interval,
            mission.photoSpacing, mission.executionDistance, mission.executionDuration].every(value => Number.isFinite(value) && value > 0)
        || ![mission.sideOverlap, mission.forwardOverlap].every(value => Number.isFinite(value) && value >= 0 && value < 100)
        || !Number.isFinite(mission.heading) || !Number.isFinite(mission.pitch)) {
        throw new Error('斜面航线的航点、高度或拍照参数无效，请重新检查测区。');
    }
}
function action(id, func, params) {
    return field('action', fields({ actionId: id, actionActuatorFunc: func, actionActuatorFuncParam: fields(params) }));
}
function group(id, start, end, trigger, actions, interval) {
    return field('actionGroup', fields({
        actionGroupId: id, actionGroupStartIndex: start, actionGroupEndIndex: end, actionGroupMode: 'sequence',
        actionTrigger: field('actionTriggerType', trigger) + (interval === undefined ? '' : field('actionTriggerParam', interval)),
    }) + actions);
}
function gimbal(pitch, initialize = false) {
    return action(0, 'gimbalRotate', {
        gimbalHeadingYawBase: 'aircraft', gimbalRotateMode: 'absoluteAngle',
        gimbalPitchRotateEnable: 1, gimbalPitchRotateAngle: pitch, gimbalRollRotateEnable: 0, gimbalRollRotateAngle: 0,
        gimbalYawRotateEnable: Number(initialize), gimbalYawRotateAngle: 0, gimbalRotateTimeEnable: 0,
        gimbalRotateTime: 10, payloadPositionIndex: 0,
    });
}
function execution(mission, format, config, initializeFocus) {
    const last = mission.points.length - 1;
    const timed = mission.shooting === 'time';
    const capture = { payloadPositionIndex: 0, useGlobalPayloadLensIndex: 0, payloadLensIndex: format };
    const startActions = timed
        ? group(0, 0, last, 'betweenAdjacentPoints', gimbal(mission.pitch) + action(1, 'startTimeLapse', {
            ...capture, minShootInterval: mission.interval,
        })) + group(1, 0, last, 'multipleTiming', gimbal(mission.pitch), mission.interval)
        : group(0, 0, last, 'betweenAdjacentPoints', gimbal(mission.pitch))
            + group(1, 0, last, 'multipleDistance', action(0, 'takePhoto', capture), mission.photoSpacing);
    const stopActions = timed
        ? group(2, last, last, 'reachPoint', action(0, 'stopTimeLapse', { payloadPositionIndex: 0, payloadLensIndex: format }))
        : '';
    const initialization = gimbal(mission.pitch, true) + action(1, 'hover', { hoverTime: 0.5 })
        + (initializeFocus ? action(2, 'setFocusType', { cameraFocusType: 'manual', payloadPositionIndex: 0 })
            + action(3, 'focus', {
                focusX: 0, focusY: 0, focusRegionWidth: 0, focusRegionHeight: 0,
                isPointFocus: 0, isInfiniteFocus: 1, payloadPositionIndex: 0, isCalibrationFocus: 0,
            }) + action(4, 'hover', { hoverTime: 1 }) : '');
    const heading = field('waypointHeadingParam', fields({
        waypointHeadingMode: 'fixed', waypointHeadingAngle: mission.heading, waypointPoiPoint: '0,0,0',
        waypointHeadingAngleEnable: 1, waypointHeadingPathMode: 'followBadArc', waypointHeadingPoiIndex: 0,
    }));
    const placemarks = mission.points.map((point, index) => {
        const damping = mission.turnDamping[index] ?? 0;
        const turn = field('waypointTurnParam', fields({
            waypointTurnMode: damping > 0.2 ? 'coordinateTurn' : 'toPointAndStopWithDiscontinuityCurvature',
            waypointTurnDampingDist: damping > 0.2 ? damping : 0,
        }));
        return `<Placemark>
    <Point><coordinates>${point.lng},${point.lat}</coordinates></Point>
    ${fields({ index, executeHeight: point.altitude, waypointSpeed: mission.speed })}
    ${heading}${turn}${field('useStraightLine', 1)}
    ${index === 0 ? startActions : index === last ? stopActions : ''}
    ${field('waypointGimbalHeadingParam', fields({ waypointGimbalPitchAngle: 0, waypointGimbalYawAngle: 0 }))}
    ${fields({ isRisky: 0, waypointWorkType: 0 })}
  </Placemark>`;
    }).join('');
    return document(config, fields({
        templateId: 0, executeHeightMode: 'WGS84', waylineId: 0,
        distance: mission.executionDistance, duration: mission.executionDuration, autoFlightSpeed: mission.speed,
    }) + field('startActionGroup', initialization)
        + field('realTimeFollowSurfaceByFov', 0) + placemarks);
}
export async function exportSlopeKmz(route, services = {}) {
    const mission = route.slopeMission;
    validateMission(mission);
    const model = route.waypointAircraftModel;
    if (!model)
        throw new Error('请先选择斜面航线机型。');
    const aircraft = getAircraftProfile(model);
    const profile = getDroneProfile(model);
    const payload = spatialSurveyPayload(model, route.waypointPayload);
    const lenses = slopeLenses(model, route.waypointPayload).filter(lens => mission.lensIds.includes(lens.id));
    if (!aircraft || !profile || !payload || !lenses.length || lenses.length !== mission.lensIds.length) {
        throw new Error('所选机型或镜头不支持斜面航线导出。');
    }
    if (Math.max(mission.speed, mission.transitSpeed) > profile.maxSpeed) {
        throw new Error('斜面航线速度或起飞速度超出所选机型的上限。');
    }
    const format = lenses.map(lens => lens.wpmlLensIndex || 'wide').join(',');
    const payloadSub = lenses.find(lens => lens.id === 'ir')?.djiPayloadSubEnumValue
        ?? lenses[0]?.djiPayloadSubEnumValue ?? payload.djiPayloadSubEnumValue;
    const config = (reference) => field('missionConfig', fields({
        flyToWaylineMode: mission.climb === 'inclined' ? 'pointToPoint' : 'safely',
        finishAction: mission.finish, exitOnRCLost: 'goContinue', executeRCLostAction: 'goBack',
        takeOffSecurityHeight: mission.clearance,
    }) + (reference ? fields({
        takeOffRefPoint: `${mission.origin.lat},${mission.origin.lng},${mission.origin.altitude}`,
        takeOffRefPointYaw: 0, takeOffRefPointAGLHeight: 0,
    }) : '') + fields({
        globalTransitionalSpeed: mission.transitSpeed, globalRTHHeight: Math.max(100, mission.clearance),
        droneInfo: fields({ droneEnumValue: aircraft.droneEnumValue, droneSubEnumValue: aircraft.droneSubEnumValue }),
        waylineAvoidLimitAreaMode: 0,
        payloadInfo: fields({
            payloadEnumValue: payload.djiPayloadEnumValue, payloadSubEnumValue: payloadSub,
            payloadPositionIndex: payload.payloadPositionIndex,
        }),
    }));
    // Slope polygon coordinates and executable heights are always ellipsoidal. Only the
    // template's nominal shoot-height pair uses the heightMode conversion.
    const offset = await services.geoidOffset?.(mission.origin);
    const heightMode = !Number.isFinite(offset) ? 'relativeToStartPoint' : 'EGM96';
    // Match DJI's space-delimited four-point slope template for FlightHub import.
    const faceCoordinates = mission.face.map(point => `${point.lng},${point.lat},${point.altitude}`).join(' ');
    const polygon = `<Polygon><outerBoundaryIs><LinearRing><coordinates>${faceCoordinates}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
    const template = document(config(true), fields({
        templateType: 'mapping2d', templateId: 0,
        waylineCoordinateSysParam: fields({ coordinateMode: 'WGS84', heightMode, globalShootHeight: mission.surfaceDistance }),
        autoFlightSpeed: mission.speed,
        payloadParam: fields({
            payloadPositionIndex: payload.payloadPositionIndex, focusMode: 'firstPoint', meteringMode: 'average',
            returnMode: 'singleReturnStrongest', samplingRate: 240000, scanningMode: 'repetitive', imageFormat: format, photoSize: 'default_l',
        }),
    }) + `<Placemark>${fields({
        caliFlightEnable: 0, elevationOptimizeEnable: 0, smartObliqueEnable: 0, quickOrthoMappingEnable: 0,
        facadeWaylineEnable: 1, isLookAtSceneSet: 0, shootType: mission.shooting, direction: mission.direction,
        margin: 0, efficiencyFlightModeEnable: 0, doubleGridWaylineEnable: 0,
        overlap: fields({ orthoCameraOverlapH: mission.forwardOverlap, orthoCameraOverlapW: mission.sideOverlap }),
    })}${polygon}${fields({ ellipsoidHeight: mission.surfaceDistance + (Number.isFinite(offset) ? offset : 0), height: mission.surfaceDistance })}</Placemark>`);
    const zip = new JSZip();
    zip.file('wpmz/template.kml', template);
    zip.file('wpmz/waylines.wpml', execution(mission, format, config(false), model === 'Matrice 4TD'));
    return new Blob([await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })], {
        type: 'application/vnd.google-earth.kmz',
    });
}
