/**
 * 斜面航线面板。字段、步进和默认值来自司空 facade 表单：
 * 相对被摄面距离 3–100 m，重叠率 10–90，起飞速度 1–15 m/s，安全起飞高度默认 20 m。
 */
import { reactive } from 'vue';

export type SlopeStage = 'baseline' | 'height' | 'done';
export type SlopeClimb = 'vertical' | 'inclined';
export type SlopeShooting = 'time' | 'distance';
export type SlopeFinish = 'goHome' | 'gotoFirstWaypoint' | 'noAction' | 'autoLand';

export interface SlopeVertex {
	lng: number;
	lat: number;
	altitude: number;
}

export const slopeConfig = reactive({
	stage: 'baseline' as SlopeStage,
	tip: '点击地图确认被测面的基准线',
	shiftTip: '',
	vertices: [] as SlopeVertex[],
	/** 相对被摄面距离，米。GSD 由这个距离和镜头换算。 */
	distance: 0,
	direction: 0 as 0 | 90,
	climb: 'vertical' as SlopeClimb,
	clearance: 20,
	speed: 15,
	transitSpeed: 15,
	sideOverlap: 70,
	forwardOverlap: 80,
	shooting: 'time' as SlopeShooting,
	finish: 'goHome' as SlopeFinish,
	lensIds: ['wide'] as string[],
	east: 0,
	north: 0,
	up: 0,
	x: 0,
	y: 0,
	z: 0,
	/** 航线相对顶点顺序法线的一侧。1 为法线正向，导入文件按这个方向记录。 */
	routeSign: null as 1 | -1 | null,
	/** 传给算法的翻转量，由 routeSign 和起飞点所在半空间决定。 */
	flip: false,
	reversePath: false,
	pickingStart: false,
	area: 0,
	lineLength: 0,
	flyTime: '0 m 0 s',
	photoCount: 0,
	planError: '',
});
