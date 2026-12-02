/**
 * 几何体航线参数。字段和默认值来自司空编辑器的 mappingPrismInfo / mappingCylinderInfo。
 */
import { reactive, watchEffect } from 'vue';
import { calculateSolidSurveyArea } from '../utils/solidGeometry';

export type SolidMode = 'prism' | 'cylinder';
export type SolidDrawStage = 'idle' | 'base' | 'height' | 'done';

export interface SolidCoordinate {
	longitude: number;
	latitude: number;
	height: number;
}

export interface SolidConfig {
	mode: SolidMode;
	stage: SolidDrawStage;
	coordinates: SolidCoordinate[];
	radius: number;
	/** 相对被摄面距离，米。对应 globalShootHeight。 */
	shootDistance: number;
	bottomAsl: number;
	topAsl: number;
	/** 0 水平方向，1 垂直方向。 */
	trajectoryType: 0 | 1;
	shootTopFace: boolean;
	sideSpeed: number;
	/** 0 从底部开始，1 从顶部开始。 */
	startPosition: 0 | 1;
	/** 1 自动返航，3 返回起始点，0 退出航线模式，2 原地降落。 */
	finishAction: number;
	takeoffSpeed: number;
	sideOverlap: number;
	headingOverlap: number;
	scanExtent: number;
	scanOffset: number;
	/** 0 等时间隔，1 等距间隔。 */
	shootType: 0 | 1;
	area: number;
	lineLength: number;
	flyTime: string;
	photoCount: number;
}

export const solidConfig = reactive<SolidConfig>({
	mode: 'prism',
	stage: 'idle',
	coordinates: [],
	radius: 0,
	shootDistance: 30,
	bottomAsl: 0,
	topAsl: 0.5,
	trajectoryType: 0,
	shootTopFace: true,
	sideSpeed: 15,
	startPosition: 0,
	finishAction: 1,
	takeoffSpeed: 15,
	sideOverlap: 70,
	headingOverlap: 80,
	scanExtent: 100,
	scanOffset: 0,
	shootType: 0,
	area: 0,
	lineLength: 0,
	flyTime: '0',
	photoCount: 0,
});

watchEffect(() => {
	const minimumTop = solidConfig.bottomAsl + 0.5;
	if (solidConfig.topAsl < minimumTop) {
		solidConfig.topAsl = minimumTop;
	}
	// 拉高度时只改几何体，面积等松手确认后再算。
	if (solidConfig.stage === 'height') {
		return;
	}
	solidConfig.area = calculateSolidSurveyArea(solidConfig);
});

export function solidBodyHeight(): number {
	return Math.max(0, solidConfig.topAsl - solidConfig.bottomAsl);
}
