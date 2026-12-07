<!--
带状航线参数。控件和文案对齐司空 mappingStripe 表单。
-->
<template>
	<div class="config-box">
		<div class="wayline-title__name">带状航线</div>
		<div class="wayline-title__param">
			<div class="param-option"><div class="param-value">{{ centerText }}</div></div>
			<div class="param-option"><div class="param-value">{{ areaText }}</div></div>
			<div class="param-option"><div class="param-value">{{ lengthText }}</div></div>
			<div class="param-option"><div class="param-value">{{ stripConfig.flyTime }}</div></div>
			<div class="param-option"><div class="param-value">{{ stripConfig.photoCount }}</div></div>
		</div>
		<div class="group-area">
			<el-scrollbar>
				<div class="scrollbar-container">
					<el-tooltip placement="right" :offset="16" content="“起飞点”仅做航线规划参考，飞机执行航线时以飞机真实的起飞点为准。">
						<div v-if="isTakeoffSet" class="base-box takeoff-box">
							<div>已设置参考起飞点</div>
							<p class="takeoff-action" @click="emit('update-fly-point')">{{ flyPointStatus ? '取消设置' : '重设起飞点' }}</p>
						</div>
						<div v-else class="base-box no-takeoff" @click="emit('update-fly-point')">参考起飞点未设置</div>
					</el-tooltip>

					<div class="base-box">
						<div>选择镜头</div>
						<div class="lens-row">
							<button v-for="lens in lenses" :key="lens.id" type="button" class="lens" :class="{ 'lens-on': stripConfig.lensIds.includes(lens.id) }" @click="toggleLens(lens.id)">
								{{ lens.label }}
							</button>
						</div>
					</div>

					<div class="base-box">
						<div class="mode-switch">
							<button type="button" :class="{ on: !stripConfig.singleLine }" @click="stripConfig.singleLine = false">弓字航线</button>
							<button type="button" :class="{ on: stripConfig.singleLine }" @click="enableSingleLine">单航线</button>
						</div>
						<p v-if="stripConfig.singleLine" class="hint">开启后，飞行器沿中心线飞行一条航线，外扩距离会影响飞行高度。</p>
						<div class="extend-label">{{ stripConfig.singleLine ? '外扩距离' : '左外扩距离' }}</div>
						<div class="step-row">
							<button type="button" class="step" @click="stepExtend('left', -100)">-100</button>
							<button type="button" class="step" @click="stepExtend('left', -10)">-10</button>
							<div class="step-value">{{ stripConfig.leftExtend }} <span>m</span></div>
							<button type="button" class="step" @click="stepExtend('left', 10)">+10</button>
							<button type="button" class="step" @click="stepExtend('left', 100)">+100</button>
						</div>
						<template v-if="!stripConfig.singleLine">
							<div class="extend-label">右外扩距离</div>
							<div class="step-row">
								<button type="button" class="step" @click="stepExtend('right', -100)">-100</button>
								<button type="button" class="step" @click="stepExtend('right', -10)">-10</button>
								<div class="step-value">{{ stripConfig.rightExtend }} <span>m</span></div>
								<button type="button" class="step" @click="stepExtend('right', 10)">+10</button>
								<button type="button" class="step" @click="stepExtend('right', 100)">+100</button>
							</div>
							<div class="extend-label">切割距离</div>
							<div class="step-row">
								<button type="button" class="step" @click="stepCutting(-100)">-100</button>
								<button type="button" class="step" @click="stepCutting(-10)">-10</button>
								<div class="step-value">{{ stripConfig.cuttingDistance }} <span>m</span></div>
								<button type="button" class="step" @click="stepCutting(10)">+10</button>
								<button type="button" class="step" @click="stepCutting(100)">+100</button>
							</div>
						</template>
						<button type="button" class="flip" :disabled="stripConfig.vertices.length < 2" @click="flipSurvey">翻转测区</button>
					</div>

					<div v-for="lens in selectedLenses" :key="lens.id" class="base-box">
						<div>GSD（{{ lens.label }}）</div>
						<div class="step-row">
							<button type="button" class="step" @click="stepGsd(lens.id, -1)">-1</button>
							<button type="button" class="step" @click="stepGsd(lens.id, -0.1)">-0.1</button>
							<div class="step-value">{{ gsdText(lens.id) }} <span>cm/pixel</span></div>
							<button type="button" class="step" @click="stepGsd(lens.id, 0.1)">+0.1</button>
							<button type="button" class="step" @click="stepGsd(lens.id, 1)">+1</button>
						</div>
					</div>

					<div class="base-box">
						<div>航点高度模式</div>
						<div class="mode-switch height-switch">
							<button type="button" :class="{ on: stripConfig.heightMode === 'absolute' }" @click="stripConfig.heightMode = 'absolute'">海拔高度</button>
							<button type="button" :class="{ on: stripConfig.heightMode === 'relative' }" @click="stripConfig.heightMode = 'relative'">相对起飞点高度</button>
							<button type="button" :class="{ on: stripConfig.heightMode === 'agl' }" @click="stripConfig.heightMode = 'agl'">相对地形高度</button>
						</div>
						<div class="step-row">
							<button type="button" class="step" @click="stepHeight(-100)">-100</button>
							<button type="button" class="step" @click="stepHeight(-10)">-10</button>
							<div class="step-value">{{ trimNumber(stripConfig.flightHeight) }} <span>m</span></div>
							<button type="button" class="step" @click="stepHeight(10)">+10</button>
							<button type="button" class="step" @click="stepHeight(100)">+100</button>
						</div>
					</div>

					<div class="base-box">
						<el-tooltip placement="right" :offset="16">
							<template #content>
								<p class="climb-tip">垂直爬升：飞行器爬升到航线起始点高度后，再飞向航线起始点。</p>
								<p class="climb-tip">倾斜爬升：飞行器爬升到“安全起飞高度”后，再直线飞到航线起始点。</p>
							</template>
							<div class="mode-switch">
								<button type="button" :class="{ on: stripConfig.climb === 'vertical' }" @click="stripConfig.climb = 'vertical'">垂直爬升</button>
								<button type="button" :class="{ on: stripConfig.climb === 'inclined' }" @click="stripConfig.climb = 'inclined'">倾斜爬升</button>
							</div>
						</el-tooltip>
						<div class="extend-label">安全起飞高度</div>
						<div class="step-row">
							<button type="button" class="step" @click="stepClearance(-100)">-100</button>
							<button type="button" class="step" @click="stepClearance(-10)">-10</button>
							<div class="step-value">{{ trimNumber(stripConfig.clearance) }} <span>m</span></div>
							<button type="button" class="step" @click="stepClearance(10)">+10</button>
							<button type="button" class="step" @click="stepClearance(100)">+100</button>
						</div>
					</div>

					<div class="base-box">
						<div>全局航线速度</div>
						<div class="step-row speed-row">
							<button type="button" class="step" @click="stepSpeed(-1)">-</button>
							<div class="step-value">{{ trimNumber(stripConfig.speed) }} <span>m/s</span></div>
							<button type="button" class="step" @click="stepSpeed(1)">+</button>
						</div>
					</div>

					<div v-if="!stripConfig.singleLine" class="base-box">
						<div class="extend-label">航线方向</div>
						<el-select v-model="stripConfig.direction" class="full-select">
							<el-option label="平行于中心线" :value="0" />
							<el-option label="垂直于中心线" :value="90" />
						</el-select>
					</div>

					<div class="base-box">
						<div class="switch-row">
							<span>高程优化</span>
							<el-switch v-model="stripConfig.elevationOptimize" />
						</div>
						<div v-if="!stripConfig.singleLine && stripConfig.direction !== 90" class="switch-row">
							<span>边缘图像优化</span>
							<el-switch v-model="stripConfig.boundaryOptimize" />
						</div>
					</div>

					<div class="base-box">
						<div class="extend-label">完成动作</div>
						<el-select v-model="stripConfig.finish" class="full-select">
							<el-option label="自动返航" value="goHome" />
							<el-option label="返回航线起始点悬停" value="gotoFirstWaypoint" />
							<el-option label="退出航线模式" value="noAction" />
							<el-option label="原地降落" value="autoLand" />
						</el-select>
					</div>

					<el-collapse class="advanced">
						<el-collapse-item title="高级设置" name="advanced">
							<div class="extend-label">起飞速度</div>
							<div class="step-row speed-row">
								<button type="button" class="step" @click="stepTransit(-1)">-</button>
								<div class="step-value">{{ trimNumber(stripConfig.transitSpeed) }} <span>m/s</span></div>
								<button type="button" class="step" @click="stepTransit(1)">+</button>
							</div>
							<div class="extend-label">旁向重叠率</div>
							<div class="step-row">
								<button type="button" class="step" @click="stepOverlap('sideOverlap', -10)">-10</button>
								<button type="button" class="step" @click="stepOverlap('sideOverlap', -5)">-5</button>
								<button type="button" class="step" @click="stepOverlap('sideOverlap', -1)">-1</button>
								<div class="step-value">{{ stripConfig.sideOverlap }} <span>%</span></div>
								<button type="button" class="step" @click="stepOverlap('sideOverlap', 1)">+1</button>
								<button type="button" class="step" @click="stepOverlap('sideOverlap', 5)">+5</button>
								<button type="button" class="step" @click="stepOverlap('sideOverlap', 10)">+10</button>
							</div>
							<div class="extend-label">航向重叠率</div>
							<div class="step-row">
								<button type="button" class="step" @click="stepOverlap('forwardOverlap', -10)">-10</button>
								<button type="button" class="step" @click="stepOverlap('forwardOverlap', -5)">-5</button>
								<button type="button" class="step" @click="stepOverlap('forwardOverlap', -1)">-1</button>
								<div class="step-value">{{ stripConfig.forwardOverlap }} <span>%</span></div>
								<button type="button" class="step" @click="stepOverlap('forwardOverlap', 1)">+1</button>
								<button type="button" class="step" @click="stepOverlap('forwardOverlap', 5)">+5</button>
								<button type="button" class="step" @click="stepOverlap('forwardOverlap', 10)">+10</button>
							</div>
							<div class="extend-label">拍照模式</div>
							<el-select v-model="stripConfig.shooting" class="full-select">
								<el-option label="等时间隔拍照" value="time" />
								<el-option label="等距间隔拍照" value="distance" />
							</el-select>
							<div v-if="!stripConfig.singleLine && stripConfig.direction !== 90" class="switch-row">
								<span>是否包含中心线</span>
								<el-switch v-model="stripConfig.includeCenter" />
							</div>
						</el-collapse-item>
					</el-collapse>
					<p v-if="stripConfig.planError" class="plan-error">{{ stripConfig.planError }}</p>
				</div>
			</el-scrollbar>
		</div>
	</div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import globeConfig from '../config/planarConfig';
import { stripConfig } from '../config/stripConfig';
import { selectedStripLenses, stripGsdCm, stripLenses, stripSpeedMax } from '../utils/stripPlan';

defineProps<{
	flyPointStatus: boolean;
}>();

const emit = defineEmits<{
	(event: 'update-fly-point'): void;
}>();

const isTakeoffSet = computed(() => globeConfig.isSetTakeoffPoint);
const lenses = computed(() => stripLenses());
const selectedLenses = computed(() => selectedStripLenses());
const centerText = computed(() => `${stripConfig.centerLength.toFixed(1)} m`);
const areaText = computed(() => `${stripConfig.area.toFixed(2)} m²`);
const lengthText = computed(() => `${stripConfig.lineLength.toFixed(1)} m`);

function gsdText(id: string): string {
	const lens = lenses.value.find((item) => item.id === id);
	if (!lens) {
		return '--';
	}
	return trimNumber(stripGsdCm(lens));
}

function stepGsd(id: string, delta: number): void {
	const lens = lenses.value.find((item) => item.id === id);
	if (!lens) {
		return;
	}
	const gsd = clamp(stripGsdCm(lens) + delta, 0.5, 50);
	const height = (gsd * lens.focalLengthMm * lens.imageWidthPx) / (lens.sensorWidthMm * 100);
	stripConfig.flightHeight = clamp(Math.round(height * 10) / 10, 10, 1500);
}

function stepExtend(side: 'left' | 'right', delta: number): void {
	const next = clamp(stripConfig[side === 'left' ? 'leftExtend' : 'rightExtend'] + delta, 10, 1000);
	if (stripConfig.singleLine) {
		stripConfig.leftExtend = next;
		stripConfig.rightExtend = next;
		return;
	}
	if (side === 'left') {
		stripConfig.leftExtend = next;
	} else {
		stripConfig.rightExtend = next;
	}
}

function enableSingleLine(): void {
	stripConfig.singleLine = true;
	stripConfig.rightExtend = stripConfig.leftExtend;
}

function stepCutting(delta: number): void {
	stripConfig.cuttingDistance = clamp(stripConfig.cuttingDistance + delta, 100, 200000);
}

function stepHeight(delta: number): void {
	stripConfig.flightHeight = clamp(Math.round((stripConfig.flightHeight + delta) * 10) / 10, 10, 1500);
}

function stepClearance(delta: number): void {
	stripConfig.clearance = clamp(stripConfig.clearance + delta, 2, 1500);
}

function stepSpeed(delta: number): void {
	stripConfig.speed = clamp(Math.round((stripConfig.speed + delta) * 10) / 10, 1, stripSpeedMax());
}

function stepTransit(delta: number): void {
	stripConfig.transitSpeed = clamp(Math.round((stripConfig.transitSpeed + delta) * 10) / 10, 1, 15);
}

function stepOverlap(field: 'sideOverlap' | 'forwardOverlap', delta: number): void {
	stripConfig[field] = clamp(stripConfig[field] + delta, 10, 90);
}

function toggleLens(id: string): void {
	const selected = stripConfig.lensIds.includes(id);
	if (selected && selectedStripLenses().length === 1) {
		return;
	}
	stripConfig.lensIds = selected ? stripConfig.lensIds.filter((item) => item !== id) : [...stripConfig.lensIds, id];
}

function flipSurvey(): void {
	if (stripConfig.vertices.length < 2) {
		return;
	}
	stripConfig.vertices = [...stripConfig.vertices].reverse();
}

function trimNumber(value: number): string {
	return value.toFixed(2).replace(/\.?0+$/, '');
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
</script>

<style scoped lang="scss">
.config-box {
	width: 400px;
	height: 100%;
	min-height: 0;
	display: flex;
	flex-direction: column;
	background: #101010;
	color: #fff;
}
.wayline-title__name {
	padding: 16px;
	font-size: 16px;
	line-height: 24px;
}
.wayline-title__param {
	display: flex;
	border-top: 1px solid rgba(255, 255, 255, 0.15);
	border-bottom: 1px solid rgba(255, 255, 255, 0.15);
}
.param-option {
	flex: 1;
	display: flex;
	align-items: center;
	justify-content: center;
	height: 60px;
	border-left: 1px solid rgba(255, 255, 255, 0.1);
}
.param-value {
	font-size: 14px;
	line-height: 22px;
	text-align: center;
}
.group-area {
	flex: 1;
	min-height: 0;
	padding: 16px;
}
.scrollbar-container {
	display: flex;
	flex-direction: column;
	gap: 12px;
}
.base-box {
	background: #232323;
	border-radius: 8px;
	padding: 16px;
	font-size: 14px;
}
.takeoff-box {
	display: flex;
	justify-content: space-between;
	align-items: center;
}
.takeoff-action {
	color: #2d8cf0;
	cursor: pointer;
	margin: 0;
}
.no-takeoff {
	background: #2d8cf0;
	text-align: center;
	cursor: pointer;
}
.lens-row,
.step-row,
.mode-switch {
	display: flex;
	align-items: center;
	gap: 6px;
	margin-top: 8px;
}
.lens,
.step,
.mode-switch button,
.flip {
	border: 0;
	border-radius: 2px;
	background: #3c3c3c;
	color: #fff;
	cursor: pointer;
}
.lens,
.mode-switch button {
	flex: 1;
	height: 28px;
}
.lens-on,
.mode-switch .on {
	background: #2d8cf0;
}
.height-switch button {
	font-size: 12px;
	padding: 0 4px;
}
.step {
	min-width: 36px;
	height: 22px;
	padding: 0 4px;
}
.step-value {
	flex: 1;
	text-align: center;
	white-space: nowrap;
}
.step-value span,
.extend-label,
.hint {
	color: rgba(255, 255, 255, 0.65);
}
.extend-label,
.hint {
	margin-top: 12px;
}
.hint {
	margin-bottom: 0;
}
.flip {
	width: 100%;
	height: 32px;
	margin-top: 12px;
	background: #2d8cf0;
}
.flip:disabled {
	opacity: 0.45;
	cursor: default;
}
.speed-row {
	justify-content: center;
}
.full-select {
	width: 100%;
	margin-top: 8px;
}
.switch-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-top: 12px;
}
.advanced {
	background: #232323;
	border: 0;
	border-radius: 8px;
	padding: 0 16px 12px;
	.extend-label,
	.step-value,
	.step-value span {
		color: #fff;
	}
}
.plan-error {
	color: #ff6b6b;
	margin: 0;
}
.climb-tip {
	margin: 0 0 8px;
}
:deep(.el-collapse-item__header),
:deep(.el-collapse-item__wrap),
:deep(.el-collapse-item__content) {
	background: transparent;
	color: #fff;
	border: 0;
}
:deep(.el-select__wrapper) {
	background: #101010;
}
:deep(.el-select__placeholder),
:deep(.el-select__selected-item),
:deep(.el-select__caret) {
	color: #fff;
}
</style>
