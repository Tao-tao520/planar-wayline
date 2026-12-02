export const MATRICE_5_MODELS = ['Matrice 5T', 'Matrice 5TD'];
export function isMatrice4Enterprise(model) {
    return model === 'Matrice 4E' || model === 'Matrice 4T';
}
export const MATRICE_400_PAYLOADS = [
    { group: 'H30 系列', id: 'H30', code: 82, sub: 0, fixedMm: 0, lenses: 'wide,zoom', specs: '广角 4800 万像素 · 等效 24 mm；变焦 4000 万像素 · 等效 33.4–809.3 mm' },
    { group: 'H30 系列', id: 'H30T', code: 83, sub: 2, fixedMm: 0, lenses: 'wide,zoom,ir', specs: '广角与变焦规格同 H30，另配 1280 × 1024 红外热成像相机' },
    { group: 'P1 系列', id: 'P1-24mm', code: 50, sub: 0, fixedMm: 24, lenses: '', specs: '4500 万像素全画幅 · DL 24 mm F2.8 定焦镜头' },
    { group: 'P1 系列', id: 'P1-35mm', code: 50, sub: 1, fixedMm: 35, lenses: '', specs: '4500 万像素全画幅 · DL 35 mm F2.8 定焦镜头' },
    { group: 'P1 系列', id: 'P1-50mm', code: 50, sub: 2, fixedMm: 50, lenses: '', specs: '4500 万像素全画幅 · DL 50 mm F2.8 定焦镜头' },
];
export function m400Camera(route) {
    const camera = MATRICE_400_PAYLOADS.find(item => item.id === route.waypointPayload);
    if (!camera)
        throw new Error('Matrice 400 缺少有效的主相机配置。');
    return camera;
}
export const MATRICE_5_MODEL_DETAILS = {
    'Matrice 5T': { label: 'DJI Matrice 5T', platform: 'DJI RC Plus 3 行业版' },
    'Matrice 5TD': { label: 'Matrice 5TD', platform: '大疆机场 4' },
};
// Published camera specifications for the Matrice 5 series.
export const MATRICE_5_CAMERA_SPECS = {
    wideMegapixels: 50,
    wideEquivalentFocalLengthMm: 23.5,
    wideDiagonalFovDeg: 85.7,
    telephotoHybridZoom: 200,
};
export function isMatrice5Model(model) {
    return MATRICE_5_MODELS.some(item => item === model);
}
export function getMatrice5RouteModel(route) {
    const mappingModel = route?.type === 'MAPPING' ? route.mapping2dParams?.droneProfileId : undefined;
    const model = mappingModel ?? route?.waypointAircraftModel;
    return isMatrice5Model(model) ? model : undefined;
}
const matrice4EnterpriseAccessories = [
    { id: 'AS1', name: 'AS1 喊话器', label: 'AS1 喊话器', icon: '📢', desc: '支持实时喊话、录音、音频导入和文本转语音' },
    { id: 'AL1', name: 'AL1 探照灯', label: 'AL1 探照灯', icon: '💡', desc: '支持常亮照明和频闪，可与 AS1 同时使用' },
];
export const AIRCRAFT_ACCESSORIES = {
    'Matrice 4E': matrice4EnterpriseAccessories,
    'Matrice 4T': matrice4EnterpriseAccessories,
    'Matrice 400': [
        { id: 'V1', name: 'V1 喊话器', label: 'V1 喊话器', icon: '📢', desc: '实时喊话、录音播报与文本转语音', specs: '有效播报距离 700 m，最大声压级 129 dB（1 m）' },
        { id: 'S1', name: 'S1 探照灯', label: 'S1 探照灯', icon: '💡', desc: '支持近光、远光和远近光同时开启', specs: '远近光同时开启时，100 m 最大中心照度 40 lx' },
    ],
    'Matrice 4D': [
        { id: 'AS1', name: 'AS1 喊话器', label: 'AS1 喊话器', icon: '📢', desc: '支持文本转语音TTS与高音量播报' },
        { id: 'AL1', name: 'AL1 探照灯', label: 'AL1 探照灯', icon: '💡', desc: '支持常亮照明与频闪警示' },
    ],
    'Matrice 4TD': [
        { id: 'AS1', name: 'AS1 喊话器', label: 'AS1 喊话器', icon: '📢', desc: '支持文本转语音TTS与高音量播报' },
        { id: 'AL1', name: 'AL1 探照灯', label: 'AL1 探照灯', icon: '💡', desc: '支持常亮照明与频闪警示' },
    ],
    'Matrice 5T': [
        { id: 'AS2', name: 'AS2 喊话器', label: 'AS2 喊话器', icon: '📢', desc: '支持实时喊话、录音播报、音频导入和文本转语音',
            specs: '最大音量 120 dB（1 m） · 有效播报 400 m' },
        { id: 'AL2', name: 'AL2 探照灯', label: 'AL2 探照灯', icon: '💡', desc: '支持聚光、泛光和频闪',
            specs: '聚光中心照度 10.0 ± 0.5 lx（100 m）' },
    ],
    'Matrice 5TD': [
        { id: 'AS2D', name: 'AS2D 喊话器', label: 'AS2D 喊话器', icon: '📢', desc: '支持实时喊话、录音播报、音频导入和文本转语音',
            specs: '最大音量 120.5 dB（1 m） · 有效播报 400 m' },
        { id: 'AL2D', name: 'AL2D 探照灯', label: 'AL2D 探照灯', icon: '💡', desc: '支持聚光、泛光和频闪',
            specs: '聚光中心照度 11.2 ± 0.5 lx（100 m）' },
    ],
};
export function getAircraftAccessories(model) {
    const options = model ? AIRCRAFT_ACCESSORIES[model] : undefined;
    return Array.isArray(options) ? options : [];
}
export function filterAircraftAccessories(model, ids) {
    return getAircraftAccessories(model).filter(item => ids.includes(item.id)).map(item => item.id);
}
export const AIRCRAFT_CAPABILITIES = [
    {
        model: 'Matrice 3D',
        label: 'Matrice 3D',
        verifiedExports: ['MAPPING'],
        droneEnumValue: 91,
        droneSubEnumValue: 0,
        payloadEnumValue: 81,
        payloadSubEnumValue: 0,
    },
    {
        model: 'Matrice 3TD',
        label: 'Matrice 3TD',
        verifiedExports: ['WAYPOINT', 'MAPPING'],
        droneEnumValue: 91,
        droneSubEnumValue: 1,
        payloadEnumValue: 81,
        payloadSubEnumValue: 2,
    },
    {
        model: 'Matrice 30',
        label: 'Matrice 30',
        verifiedExports: ['WAYPOINT', 'MAPPING'],
        droneEnumValue: 67,
        droneSubEnumValue: 0,
        payloadEnumValue: 52,
        payloadSubEnumValue: 0,
    },
    {
        model: 'Matrice 30T',
        label: 'Matrice 30T',
        verifiedExports: ['WAYPOINT', 'MAPPING'],
        droneEnumValue: 67,
        droneSubEnumValue: 1,
        payloadEnumValue: 53,
        payloadSubEnumValue: 2,
    },
    {
        model: 'Mavic 3E', label: 'Mavic 3E', verifiedExports: ['MAPPING'],
        droneEnumValue: 77, droneSubEnumValue: 0, payloadEnumValue: 66, payloadSubEnumValue: 0,
    },
    {
        model: 'Mavic 3T', label: 'Mavic 3T', verifiedExports: ['MAPPING'],
        droneEnumValue: 77, droneSubEnumValue: 1, payloadEnumValue: 67, payloadSubEnumValue: 0,
    },
    {
        model: 'Matrice 4D',
        label: 'Matrice 4D',
        verifiedExports: ['WAYPOINT', 'MAPPING'],
        droneEnumValue: 100,
        droneSubEnumValue: 0,
        payloadEnumValue: 98,
        payloadSubEnumValue: 0,
    },
    {
        model: 'Matrice 4TD',
        label: 'Matrice 4TD',
        verifiedExports: ['WAYPOINT', 'MAPPING'],
        droneEnumValue: 100,
        droneSubEnumValue: 1,
        payloadEnumValue: 99,
        payloadSubEnumValue: 2,
    },
    {
        model: 'Matrice 4E',
        label: 'Matrice 4E',
        verifiedExports: [],
        droneEnumValue: 99,
        droneSubEnumValue: 0,
        payloadEnumValue: 88,
        payloadSubEnumValue: 0,
    },
    {
        model: 'Matrice 4T',
        label: 'Matrice 4T',
        verifiedExports: [],
        droneEnumValue: 99,
        droneSubEnumValue: 1,
        payloadEnumValue: 89,
        payloadSubEnumValue: 0,
    },
    {
        model: 'Matrice 5T',
        label: MATRICE_5_MODEL_DETAILS['Matrice 5T'].label,
        verifiedExports: ['WAYPOINT', 'MAPPING'],
        droneEnumValue: 139,
        droneSubEnumValue: 0,
        payloadEnumValue: 128,
        payloadSubEnumValue: 2,
    },
    {
        model: 'Matrice 5TD',
        label: MATRICE_5_MODEL_DETAILS['Matrice 5TD'].label,
        verifiedExports: ['WAYPOINT', 'MAPPING'],
        droneEnumValue: 130,
        droneSubEnumValue: 0,
        payloadEnumValue: 122,
        payloadSubEnumValue: 2,
    },
];
export function getAircraftProfile(model) {
    return AIRCRAFT_CAPABILITIES.find(item => item.model === model);
}
export function getAircraftModelByDjiEnum(droneEnum, droneSubEnum = 0) {
    const match = AIRCRAFT_CAPABILITIES.find(item => item.droneEnumValue === droneEnum && item.droneSubEnumValue === droneSubEnum);
    if (match)
        return match.model;
    // 如果 subEnum 没精确匹配，先匹配 droneEnum
    const fallback = AIRCRAFT_CAPABILITIES.find(item => !isMatrice5Model(item.model) && item.droneEnumValue === droneEnum);
    return fallback?.model;
}
export function assertAircraftExportSupported(route) {
    const model = route.type === 'MAPPING' ? route.mapping2dParams?.droneProfileId : route.waypointAircraftModel;
    if (model === 'Matrice 400' && route.type === 'WAYPOINT') {
        m400Camera(route);
        if (!['ASL', 'RELATIVE_TAKEOFF'].includes(route.waypointHeightMode ?? ''))
            throw new Error('Matrice 400 请选择海拔高度或相对起飞点高度。');
        return;
    }
    if (model === 'Matrice 400' && route.type === 'MAPPING') {
        const params = route.mapping2dParams;
        const validLens = params.lensId === 'wide' || (params.payloadProfileId === 'H30T' && params.lensId === 'ir');
        if (!MATRICE_400_PAYLOADS.some(camera => camera.id === params.payloadProfileId) || !validLens) {
            throw new Error('请选择受支持的 Matrice 400 测绘相机。');
        }
        return;
    }
    if (!model)
        throw new Error('缺少机型信息，请先选择机型。');
    if (isMatrice4Enterprise(model) && route.type === 'WAYPOINT') {
        if (route.waypointHeightMode !== 'RELATIVE_TAKEOFF' && route.waypointHeightMode !== 'ASL') {
            throw new Error(`${model} 请选择相对起飞点高度或海拔高度。`);
        }
        return;
    }
    if (isMatrice4Enterprise(model) && route.type === 'MAPPING' && route.mappingTemplateType === 'mapping2d')
        return;
    const capability = AIRCRAFT_CAPABILITIES.find(item => item.model === model);
    if (!capability || !capability.verifiedExports.includes(route.type)) {
        throw new Error(`${model} 的${route.type === 'WAYPOINT' ? '航点' : '当前类型'} DJI KMZ 导出尚未验证。`);
    }
    if (route.type === 'WAYPOINT' && isMatrice5Model(model) && route.waypointHeightMode !== 'RELATIVE_TAKEOFF') {
        throw new Error(`${model} 的航点 KMZ 仅支持相对起飞点高度。`);
    }
}
// Effective mapping frame calibrated against FlightHub GSD and timed capture spacing.
export const matrice5tdInfraredLens = {
    id: 'ir', label: '红外', wpmlLensIndex: 'ir', djiPayloadSubEnumValue: 2,
    imageWidthPx: 1280, imageHeightPx: 1024, sensorWidthMm: 10.25, sensorHeightMm: 8.19,
    focalLengthMm: 16, minShootIntervalSec: 0.7
};
const matrice5MappingSpecs = {
    'Matrice 5T': { payloadId: 'm5t-payload', maxSpeed: 23, maxAltitude: 7000 },
    'Matrice 5TD': { payloadId: 'm5td-payload', maxSpeed: 15, maxAltitude: 6500 }
};
const surveyAircraft = [
    { model: 'Matrice 4E', series: 'Matrice 4 行业系列', payload: 'm4e-payload', speed: 21, altitude: 6000 },
    { model: 'Matrice 4T', series: 'Matrice 4 行业系列', payload: 'm4t-payload', speed: 21, altitude: 6000 },
    { model: 'Matrice 30', series: '经纬 M30 系列', payload: 'm30-payload', speed: 23, altitude: 5000 },
    { model: 'Matrice 30T', series: '经纬 M30 系列', payload: 'm30t-payload', speed: 23, altitude: 5000 },
    { model: 'Mavic 3E', series: 'Mavic 3 行业系列', payload: 'm3e-payload', speed: 21, altitude: 6000 },
    { model: 'Mavic 3T', series: 'Mavic 3 行业系列', payload: 'm3t-payload', speed: 21, altitude: 6000 },
];
const m30Wide = {
    id: 'wide', label: '广角', wpmlLensIndex: 'wide', focalLengthMm: 4.5,
    sensorWidthMm: 6.4, sensorHeightMm: 4.8, imageWidthPx: 4000, imageHeightPx: 3000, minShootIntervalSec: 2,
};
const m3eWide = {
    id: 'wide', label: '广角', wpmlLensIndex: 'wide', focalLengthMm: 12.29,
    sensorWidthMm: 17.4, sensorHeightMm: 13, imageWidthPx: 5280, imageHeightPx: 3956, minShootIntervalSec: 0.7,
};
const m3tWide = {
    ...m30Wide, focalLengthMm: 4.4, imageWidthPx: 8000, imageHeightPx: 6000, minShootIntervalSec: 3,
};
const thermal640 = {
    id: 'ir', label: '红外', wpmlLensIndex: 'ir', focalLengthMm: 9.1,
    sensorWidthMm: 7.68, sensorHeightMm: 6.144, imageWidthPx: 640, imageHeightPx: 512, minShootIntervalSec: 2,
};
function matrice4EnterpriseWide(fovDeg, focalLengthMm, imageWidthPx, imageHeightPx, minShootIntervalSec) {
    // Effective camera frame inferred from DJI's published diagonal FOV.
    const scale = 2 * focalLengthMm * Math.tan(fovDeg * Math.PI / 360) / Math.hypot(imageWidthPx, imageHeightPx);
    return {
        id: 'wide', label: '可见光', wpmlLensIndex: 'visable', focalLengthMm,
        sensorWidthMm: scale * imageWidthPx, sensorHeightMm: scale * imageHeightPx,
        imageWidthPx, imageHeightPx, minShootIntervalSec, enforceMinShootInterval: true,
    };
}
const m4eWide = matrice4EnterpriseWide(84, 12, 5280, 3956, 0.5);
// The existing WPML template requests default_l. Use the 12 MP wide frame for 4T.
const m4tWide = matrice4EnterpriseWide(82, 6.73, 4032, 3024, 0.7);
const m4tInfrared = {
    ...thermal640, focalLengthMm: Math.hypot(7.68, 6.144) / (2 * Math.tan(Math.PI / 8)),
    djiPayloadSubEnumValue: 2, minShootIntervalSec: 0.7, enforceMinShootInterval: true,
};
// Express the published diagonal field of view as a 4:3 equivalent frame.
const matrice5WideFocalLengthMm = MATRICE_5_CAMERA_SPECS.wideEquivalentFocalLengthMm;
const matrice5WideDiagonalMm = 2 * matrice5WideFocalLengthMm
    * Math.tan(MATRICE_5_CAMERA_SPECS.wideDiagonalFovDeg * Math.PI / 360);
const matrice5WideLens = {
    id: 'wide',
    label: '可见光',
    wpmlLensIndex: 'wide',
    sensorWidthMm: matrice5WideDiagonalMm * 4 / 5,
    sensorHeightMm: matrice5WideDiagonalMm * 3 / 5,
    focalLengthMm: matrice5WideFocalLengthMm,
    imageWidthPx: 8192,
    imageHeightPx: 6144,
    minShootIntervalSec: 0.5
};
export const DRONE_PROFILES = [
    {
        series: 'Matrice 3D 系列',
        model: 'Matrice 3D',
        djiDroneEnumValue: 91,
        djiDroneSubEnumValue: 0,
        maxSpeed: 21,
        maxAltitude: 5000,
        supportedPayloads: ['m3d-payload']
    },
    {
        series: 'Matrice 3D 系列',
        model: 'Matrice 3TD',
        djiDroneEnumValue: 91,
        djiDroneSubEnumValue: 1,
        maxSpeed: 21,
        maxAltitude: 5000,
        supportedPayloads: ['m3td-payload']
    },
    {
        series: 'Matrice 4D 系列',
        model: 'Matrice 4D',
        djiDroneEnumValue: 100,
        djiDroneSubEnumValue: 0,
        maxSpeed: 21,
        maxAltitude: 5000,
        supportedPayloads: ['m4d-payload']
    },
    {
        series: 'Matrice 4D 系列',
        model: 'Matrice 4TD',
        djiDroneEnumValue: 100,
        djiDroneSubEnumValue: 1,
        maxSpeed: 21,
        maxAltitude: 5000,
        supportedPayloads: ['m4td-payload']
    },
    {
        series: 'Matrice 400', model: 'Matrice 400', djiDroneEnumValue: 103, djiDroneSubEnumValue: 0,
        maxSpeed: 25, maxAltitude: 7000, supportedPayloads: MATRICE_400_PAYLOADS.map(camera => camera.id)
    },
    ...MATRICE_5_MODELS.map(model => {
        const aircraft = getAircraftProfile(model);
        const { payloadId, maxSpeed, maxAltitude } = matrice5MappingSpecs[model];
        return {
            series: 'Matrice 5D 系列',
            model,
            djiDroneEnumValue: aircraft.droneEnumValue,
            djiDroneSubEnumValue: aircraft.droneSubEnumValue,
            maxSpeed,
            maxAltitude,
            supportedPayloads: [payloadId]
        };
    }),
    ...surveyAircraft.map(({ model, series, payload, speed, altitude }) => {
        const aircraft = getAircraftProfile(model);
        return { model, series, supportedPayloads: [payload], maxSpeed: speed, maxAltitude: altitude,
            djiDroneEnumValue: aircraft.droneEnumValue, djiDroneSubEnumValue: aircraft.droneSubEnumValue };
    }),
];
export const PAYLOAD_PROFILES = [
    {
        id: 'm3d-payload',
        name: 'Matrice 3D 负载',
        djiPayloadEnumValue: 80,
        djiPayloadSubEnumValue: 0,
        payloadPositionIndex: 0,
        lenses: [
            {
                id: 'wide',
                label: '可见光',
                wpmlLensIndex: 'visable',
                sensorWidthMm: 17.3,
                sensorHeightMm: 13.0,
                focalLengthMm: 12.0,
                imageWidthPx: 5280,
                imageHeightPx: 3956,
                minShootIntervalSec: 0.7
            }
        ]
    },
    {
        id: 'm3td-payload',
        name: 'Matrice 3TD 负载',
        djiPayloadEnumValue: 81,
        djiPayloadSubEnumValue: 0,
        payloadPositionIndex: 0,
        lenses: [
            {
                id: 'wide',
                label: '可见光',
                wpmlLensIndex: 'visable',
                sensorWidthMm: 6.4,
                sensorHeightMm: 4.8,
                focalLengthMm: 4.5,
                imageWidthPx: 8000,
                imageHeightPx: 6000,
                minShootIntervalSec: 1.0
            },
            {
                id: 'ir',
                label: '红外',
                wpmlLensIndex: 'ir',
                sensorWidthMm: 6.4,
                sensorHeightMm: 5.12,
                focalLengthMm: 9.1,
                imageWidthPx: 640,
                imageHeightPx: 512,
                minShootIntervalSec: 2.0
            }
        ]
    },
    {
        id: 'm4d-payload',
        name: 'Matrice 4D 负载',
        djiPayloadEnumValue: 98,
        djiPayloadSubEnumValue: 0,
        payloadPositionIndex: 0,
        lenses: [
            {
                id: 'wide',
                label: '可见光',
                wpmlLensIndex: 'visable',
                sensorWidthMm: 17.3,
                sensorHeightMm: 13.0,
                focalLengthMm: 12.0,
                imageWidthPx: 5280,
                imageHeightPx: 3956,
                minShootIntervalSec: 0.7
            }
        ]
    },
    {
        id: 'm4td-payload',
        name: 'Matrice 4TD 负载',
        djiPayloadEnumValue: 99,
        djiPayloadSubEnumValue: 2,
        payloadPositionIndex: 0,
        lenses: [
            {
                id: 'wide',
                label: '可见光',
                wpmlLensIndex: 'visable',
                sensorWidthMm: 9.65,
                sensorHeightMm: 7.24,
                focalLengthMm: 6.73,
                imageWidthPx: 4032,
                imageHeightPx: 3024,
                minShootIntervalSec: 0.7
            },
            {
                id: 'ir',
                label: '红外',
                wpmlLensIndex: 'ir',
                sensorWidthMm: 6.4,
                sensorHeightMm: 5.12,
                focalLengthMm: 9.1,
                imageWidthPx: 1280,
                imageHeightPx: 1024,
                minShootIntervalSec: 2.0
            }
        ]
    },
    ...MATRICE_400_PAYLOADS.map(camera => ({
        id: camera.id, name: camera.id, djiPayloadEnumValue: camera.code,
        djiPayloadSubEnumValue: camera.fixedMm ? camera.sub : 0, payloadPositionIndex: 0,
        lenses: [{
                id: 'wide', label: camera.fixedMm ? camera.id : camera.id === 'H30T' ? '可见光' : '广角', wpmlLensIndex: camera.fixedMm ? '' : 'wide',
                sensorWidthMm: camera.fixedMm ? 35.9 : 9.65, sensorHeightMm: camera.fixedMm ? 24 : 7.24,
                imageWidthPx: camera.fixedMm ? 8192 : 4032, imageHeightPx: camera.fixedMm ? 5460 : 3024,
                gsdAxis: 'vertical', focalLengthMm: camera.fixedMm || 6.72, minShootIntervalSec: 0.7
            }, ...(camera.id === 'H30T' ? [{
                    id: 'ir', label: '红外', wpmlLensIndex: 'ir', djiPayloadSubEnumValue: 2,
                    imageWidthPx: 1280, imageHeightPx: 1024,
                    sensorWidthMm: 1280 * 0.012, sensorHeightMm: 1024 * 0.012, focalLengthMm: 24,
                    // FlightHub H30T capture groups bottom out at 1.001 s.
                    minShootIntervalSec: 1.001, enforceMinShootInterval: true
                }] : [])]
    })),
    ...MATRICE_5_MODELS.map(model => ({
        id: matrice5MappingSpecs[model].payloadId,
        name: `${model} 负载`,
        djiPayloadEnumValue: getAircraftProfile(model).payloadEnumValue,
        djiPayloadSubEnumValue: 0,
        payloadPositionIndex: 0,
        lenses: model === 'Matrice 5TD' ? [matrice5WideLens, matrice5tdInfraredLens] : [matrice5WideLens]
    })),
    ...surveyAircraft.map(({ model, payload }) => ({
        id: payload, name: `${model} 负载`, djiPayloadEnumValue: getAircraftProfile(model).payloadEnumValue,
        djiPayloadSubEnumValue: 0, payloadPositionIndex: 0,
        lenses: model === 'Matrice 4E' ? [m4eWide] : model === 'Matrice 4T' ? [m4tWide, m4tInfrared]
            : model === 'Matrice 30' ? [m30Wide] : model === 'Matrice 30T' ? [m30Wide, thermal640]
                : model === 'Mavic 3E' ? [m3eWide] : [m3tWide, thermal640],
    })),
];
export function getDroneProfile(id) {
    return DRONE_PROFILES.find(p => p.model === id);
}
export function getPayloadProfile(id) {
    return PAYLOAD_PROFILES.find(p => p.id === id);
}
export function isSpatialSurvey(type) {
    return type === 'SLOPE' || type === 'GEOMETRIC';
}
// DJI's Pilot 2 / FlightHub 2 feature matrix lists the same aircraft for both modes.
const spatialSurveyModels = new Set([
    'Matrice 3D', 'Matrice 3TD', 'Matrice 4D', 'Matrice 4TD', 'Matrice 4E', 'Matrice 4T',
    'Mavic 3E', 'Mavic 3T', 'Matrice 400', 'Matrice 5T', 'Matrice 5TD',
]);
export function supportsSpatialSurvey(model) {
    return spatialSurveyModels.has(model);
}
export function spatialSurveyPayload(model, payload) {
    const payloadId = model === 'Matrice 400' ? payload ?? 'H30' : getDroneProfile(model)?.supportedPayloads[0];
    return payloadId ? getPayloadProfile(payloadId) : undefined;
}
export function spatialSurveyLenses(model, payload) {
    const lenses = spatialSurveyPayload(model, payload)?.lenses ?? [];
    return model === 'Matrice 5T' ? [...lenses, { ...matrice5tdInfraredLens, minShootIntervalSec: 0.5 }] : lenses;
}
export function geometricSurveyLenses(model, payload) {
    return spatialSurveyLenses(model, payload).map(lens => {
        if ((model === 'Matrice 5TD' || model === 'Matrice 5T') && lens.id === 'wide') {
            // FlightHub's survey examples use the 12 MP frame. Retain the same optical coverage.
            return { ...lens, imageWidthPx: 4096, imageHeightPx: 3072 };
        }
        if (model === 'Matrice 4TD' && lens.id === 'wide') {
            return { ...lens, djiPayloadSubEnumValue: 0 };
        }
        if ((model === 'Matrice 3TD' || model === 'Matrice 4TD') && lens.id === 'ir') {
            return { ...lens, minShootIntervalSec: 0.7 };
        }
        return lens;
    });
}
export function slopeLenses(model, payload) {
    if (!supportsSpatialSurvey(model))
        return [];
    const lenses = spatialSurveyLenses(model, payload).filter(lens => lens.id === 'wide' || lens.id === 'ir');
    if (model !== 'Matrice 4TD')
        return lenses;
    // Fit the effective infrared footprint to the 33 m FlightHub slope KMZ.
    return lenses.map(lens => lens.id === 'ir' ? {
        ...lens, sensorWidthMm: 6.4, sensorHeightMm: 4.934, focalLengthMm: 10,
        djiPayloadSubEnumValue: 2, minShootIntervalSec: 0.7,
    } : { ...lens, djiPayloadSubEnumValue: 0 });
}
// DJI Enterprise aircraft / Dock 2, 3 and 4 specifications, native still-photo frame.
function lens(mm, diagonalDegrees, aspect = 4 / 3) {
    const halfHeight = Math.tan(diagonalDegrees * Math.PI / 360) / Math.hypot(aspect, 1);
    const halfWidth = halfHeight * aspect;
    return { mm, aspect, halfWidth, halfHeight, horizontalRadians: 2 * Math.atan(halfWidth) };
}
const wide84 = lens(24, 84);
const wide82 = lens(24, 82);
const wide5 = lens(MATRICE_5_CAMERA_SPECS.wideEquivalentFocalLengthMm, MATRICE_5_CAMERA_SPECS.wideDiagonalFovDeg);
const aircraftLenses = {
    'Matrice 30': wide84, 'Matrice 30T': wide84, 'Mavic 3E': wide84, 'Mavic 3T': wide84,
    'Matrice 3D': wide84, 'Matrice 3TD': wide82, 'Matrice 4D': wide84, 'Matrice 4TD': wide82,
    'Matrice 4E': wide84, 'Matrice 4T': wide82, 'Matrice 5T': wide5, 'Matrice 5TD': wide5,
};
const h30 = lens(24, 82.1);
const payloadLenses = {
    H30: h30, H30T: h30,
    'P1-24mm': lens(24, 84, 3 / 2), 'P1-35mm': lens(35, 63.5, 3 / 2), 'P1-50mm': lens(50, 46.8, 3 / 2),
};
export function waypointWideCamera(model, payload) {
    return model === 'Matrice 400' ? payloadLenses[payload ?? 'H30'] : aircraftLenses[model ?? 'Matrice 4D'];
}
export const matrice4ActionConfig = {
    zoom: {
        min: 1, max: 112, step: 1, precision: 0, defaultFactor: 7,
        equivalentBaseMm: 24,
        presets: [1, 2, 5, 7, 14, 28, 56, 112],
    },
    gimbal: { min: -90, max: 30, step: 5, defaultAngle: -90 },
    timedPhoto: { min: 1, max: 60, step: 1, precision: 0 },
    spotlightBrightness: 100,
    hoverSeconds: 3,
};
export const matrice5Config = {
    ...matrice4ActionConfig,
    zoom: {
        ...matrice4ActionConfig.zoom,
        max: MATRICE_5_CAMERA_SPECS.telephotoHybridZoom,
        equivalentBaseMm: MATRICE_5_CAMERA_SPECS.wideEquivalentFocalLengthMm,
        presets: [...matrice4ActionConfig.zoom.presets, MATRICE_5_CAMERA_SPECS.telephotoHybridZoom],
    },
    gimbal: { ...matrice4ActionConfig.gimbal, max: 90 },
    timedPhoto: { ...matrice4ActionConfig.timedPhoto, min: 0.5, step: 0.1, precision: 1 },
};
// FlightHub 2 waypoint zoom calibration, shared by payloads 122 and 128.
export const matrice5ZoomStops = [
    { factor: 1, mm: 24 }, { factor: 3, mm: 74.2 }, { factor: 6, mm: 148.4 },
    { factor: 11, mm: 252 }, { factor: 27, mm: 655.2 }, { factor: 44, mm: 1056 },
    { factor: 88, mm: 2112 }, { factor: 176, mm: 4224 },
];
export function getWaypointActionConfig(model) {
    if (model === 'Matrice 400')
        return { ...matrice4ActionConfig, zoom: { ...matrice4ActionConfig.zoom, defaultFactor: 2, min: 2, max: 400, presets: [2, 5, 10, 20, 40, 80, 160, 400] } };
    return isMatrice5Model(model) ? matrice5Config : matrice4ActionConfig;
}

export const payloadMappingSpeeds = { H30: 10, H30T: 14.3, 'P1-24mm': 11, 'P1-35mm': 15, 'P1-50mm': 13 };
