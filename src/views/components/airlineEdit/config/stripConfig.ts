/**
 * 带状航线面板。默认值和步进来自司空 mappingStripe 表单：
 * 左右外扩 50 m（10–1000），切割距离 1000 m，旁向 70%，航向 80%，速度 10 m/s。
 */
import { reactive } from 'vue';

export type StripStage = 'draw' | 'done';
export type StripHeightMode = 'absolute' | 'relative' | 'agl';
export type StripClimb = 'vertical' | 'inclined';
export type StripShooting = 'time' | 'distance';
export type StripFinish = 'goHome' | 'gotoFirstWaypoint' | 'noAction' | 'autoLand';

export interface StripVertex {
	lng: number;
	lat: number;
}

export const stripConfig = reactive({
	stage: 'draw' as StripStage,
	tip: '',
	vertices: [] as StripVertex[],
	/** 弓字航线为 false，单航线为 true。 */
	singleLine: false,
	leftExtend: 50,
	rightExtend: 50,
	cuttingDistance: 1000,
	/** 0 平行于中心线，90 垂直于中心线。 */
	direction: 0 as 0 | 90,
	flightHeight: 100,
	heightMode: 'agl' as StripHeightMode,
	climb: 'vertical' as StripClimb,
	clearance: 20,
	speed: 10,
	transitSpeed: 15,
	sideOverlap: 70,
	forwardOverlap: 80,
	shooting: 'time' as StripShooting,
	finish: 'goHome' as StripFinish,
	elevationOptimize: false,
	boundaryOptimize: false,
	includeCenter: false,
	lensIds: ['wide', 'ir'] as string[],
	activeRoute: 0,
	centerLength: 0,
	area: 0,
	lineLength: 0,
	flyTime: '0 m 0 s',
	photoCount: 0,
	planError: '',
});
