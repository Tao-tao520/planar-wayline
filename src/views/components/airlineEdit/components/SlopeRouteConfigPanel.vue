<!--
斜面航线参数。控件、步进和文案对齐司空 facade 表单。
-->
<template>
	<div class="config-box">
		<div class="wayline-title__name">斜面航线</div>
		<div class="wayline-title__param">
			<div class="param-option"><div class="param-value">{{ areaText }}</div></div>
			<div class="param-option"><div class="param-value">{{ lengthText }}</div></div>
			<div class="param-option"><div class="param-value">{{ slopeConfig.flyTime }}</div></div>
			<div class="param-option"><div class="param-value">{{ slopeConfig.photoCount }}</div></div>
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

					<div v-if="!supported" class="base-box">该机型不支持斜面航线</div>
					<template v-else>
						<div class="base-box">
							<div>选择镜头</div>
							<div class="lens-row">
								<button v-for="lens in lenses" :key="lens.id" type="button" class="lens" :class="{ 'lens-on': slopeConfig.lensIds.includes(lens.id) }" @click="toggleLens(lens.id)">
									{{ lens.name }}
								</button>
							</div>
						</div>

						<el-tooltip placement="right" :offset="16" content="GSD（Ground Sample Distance）指的是地面采样距离。在无人机测绘中，GSD是指像素大小，即每个像素代表的实际距离。GSD越小，图像分辨率越高，但数据量也会增加。调整GSD将影响航线高度等参数。">
							<div class="base-box">
								<div>GSD</div>
								<div class="step-row">
									<button type="button" class="step" @click="stepGsd(-1)">-1</button>
									<button type="button" class="step" @click="stepGsd(-0.1)">-0.1</button>
									<div class="step-value">{{ gsdText }} <span>cm/pixel</span></div>
									<button type="button" class="step" @click="stepGsd(0.1)">+0.1</button>
									<button type="button" class="step" @click="stepGsd(1)">+1</button>
								</div>
							</div>
						</el-tooltip>

						<div class="base-box">
							<div>相对被摄面距离</div>
							<div class="step-row">
								<button type="button" class="step" @click="stepDistance(-10)">-10</button>
								<button type="button" class="step" @click="stepDistance(-1)">-1</button>
								<div class="step-value">{{ slopeConfig.distance.toFixed(1) }} <span>m</span></div>
								<button type="button" class="step" @click="stepDistance(1)">+1</button>
								<button type="button" class="step" @click="stepDistance(10)">+10</button>
							</div>
							<button type="button" class="flip" :disabled="slopeConfig.vertices.length !== 4" @click="flipSurvey">翻转测区</button>
						</div>

						<div class="base-box">
							<el-tooltip placement="right" :offset="16">
								<template #content>
									<p class="climb-tip">垂直爬升：飞行器爬升到航线起始点高度后，再飞向航线起始点。</p>
									<p class="climb-tip">倾斜爬升：飞行器爬升到“安全起飞高度”后，再直线飞到航线起始点。</p>
									<p class="climb-tip">安全起飞高度：是相对起飞点的高度值。</p>
									<p class="climb-tip">飞行器起飞后，会先上升至“安全起飞高度”，再飞向航线起始点</p>
								</template>
								<div class="climb-switch">
									<button type="button" :class="{ on: slopeConfig.climb === 'vertical' }" @click="slopeConfig.climb = 'vertical'">垂直爬升</button>
									<button type="button" :class="{ on: slopeConfig.climb === 'inclined' }" @click="slopeConfig.climb = 'inclined'">倾斜爬升</button>
								</div>
							</el-tooltip>
							<div class="field-label">安全起飞高度</div>
							<div class="step-row">
								<button type="button" class="step" @click="stepClearance(-100)">-100</button>
								<button type="button" class="step" @click="stepClearance(-10)">-10</button>
								<div class="step-value">{{ clearanceText }} <span>m</span></div>
								<button type="button" class="step" @click="stepClearance(10)">+10</button>
								<button type="button" class="step" @click="stepClearance(100)">+100</button>
							</div>
						</div>

						<div class="base-box">
							<div>全局航线速度</div>
							<div class="step-row speed-row">
								<button type="button" class="step" @click="stepSpeed(-1)">-</button>
								<div class="step-value">{{ speedText }} <span>m/s</span></div>
								<button type="button" class="step" @click="stepSpeed(1)">+</button>
							</div>
						</div>

						<div class="base-box">
							<div class="field-label">航线方向</div>
							<el-select v-model="slopeConfig.direction" class="full-select">
								<el-option label="水平方向" :value="0" />
								<el-option label="垂直方向" :value="90" />
							</el-select>
							<div class="field-label">完成动作</div>
							<el-select v-model="slopeConfig.finish" class="full-select">
								<el-option label="自动返航" value="goHome" />
								<el-option label="返回航线起始点悬停" value="gotoFirstWaypoint" />
								<el-option label="退出航线模式" value="noAction" />
								<el-option label="原地降落" value="autoLand" />
							</el-select>
						</div>

						<el-collapse class="advanced">
							<el-collapse-item title="高级设置" name="advanced">
								<div class="field-label">起飞速度</div>
								<div class="step-row speed-row">
									<button type="button" class="step" @click="stepTransit(-1)">-</button>
									<div class="step-value">{{ transitText }} <span>m/s</span></div>
									<button type="button" class="step" @click="stepTransit(1)">+</button>
								</div>
								<div class="field-label">旁向重叠率</div>
								<div class="step-row">
									<button type="button" class="step" @click="stepOverlap('sideOverlap', -10)">-10</button>
									<button type="button" class="step" @click="stepOverlap('sideOverlap', -5)">-5</button>
									<button type="button" class="step" @click="stepOverlap('sideOverlap', -1)">-1</button>
									<div class="step-value">{{ slopeConfig.sideOverlap }} <span>%</span></div>
									<button type="button" class="step" @click="stepOverlap('sideOverlap', 1)">+1</button>
									<button type="button" class="step" @click="stepOverlap('sideOverlap', 5)">+5</button>
									<button type="button" class="step" @click="stepOverlap('sideOverlap', 10)">+10</button>
								</div>
								<div class="field-label">航向重叠率</div>
								<div class="step-row">
									<button type="button" class="step" @click="stepOverlap('forwardOverlap', -10)">-10</button>
									<button type="button" class="step" @click="stepOverlap('forwardOverlap', -5)">-5</button>
									<button type="button" class="step" @click="stepOverlap('forwardOverlap', -1)">-1</button>
									<div class="step-value">{{ slopeConfig.forwardOverlap }} <span>%</span></div>
									<button type="button" class="step" @click="stepOverlap('forwardOverlap', 1)">+1</button>
									<button type="button" class="step" @click="stepOverlap('forwardOverlap', 5)">+5</button>
									<button type="button" class="step" @click="stepOverlap('forwardOverlap', 10)">+10</button>
								</div>
								<div class="field-label">拍照模式</div>
								<el-select v-model="slopeConfig.shooting" class="full-select">
									<el-option label="等时间隔拍照" value="time" />
									<el-option label="等距间隔拍照" value="distance" />
								</el-select>
								<button type="button" class="start-point" @click="pickStart">设置航线起始点</button>
							</el-collapse-item>
						</el-collapse>
						<p v-if="slopeConfig.planError" class="plan-error">{{ slopeConfig.planError }}</p>
					</template>
				</div>
			</el-scrollbar>
		</div>
	</div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import globeConfig from '../config/planarConfig';
import { slopeConfig } from '../config/slopeConfig';
import { ensureSlopeDistance, slopeGsdFactor, slopeLensChoices, slopeSpeedMax } from '../utils/slopePlan';

defineProps<{
	flyPointStatus: boolean;
}>();

const emit = defineEmits<{
	(event: 'update-fly-point'): void;
}>();

ensureSlopeDistance();

const isTakeoffSet = computed(() => globeConfig.isSetTakeoffPoint);
const lenses = computed(() => slopeLensChoices());
const supported = computed(() => lenses.value.length > 0);
const gsdText = computed(() => {
	const factor = slopeGsdFactor();
	if (!factor || slopeConfig.distance < 3) {
		return '--';
	}
	const text = (slopeConfig.distance * factor).toFixed(2);
	return text.replace(/\.?0+$/, '');
});
const areaText = computed(() => `${slopeConfig.area.toFixed(2)} m²`);
const lengthText = computed(() => `${slopeConfig.lineLength.toFixed(1)} m`);
const speedText = computed(() => trimNumber(slopeConfig.speed));
const transitText = computed(() => trimNumber(slopeConfig.transitSpeed));
const clearanceText = computed(() => trimNumber(slopeConfig.clearance));

function stepGsd(delta: number): void {
	const factor = slopeGsdFactor();
	if (!factor) {
		return;
	}
	const gsd = clamp(slopeConfig.distance * factor + delta, 3 * factor, 100 * factor);
	slopeConfig.distance = clamp(Math.round((gsd / factor) * 10) / 10, 3, 100);
}

function stepDistance(delta: number): void {
	slopeConfig.distance = clamp(Math.round((slopeConfig.distance + delta) * 10) / 10, 3, 100);
}

function stepClearance(delta: number): void {
	slopeConfig.clearance = clamp(slopeConfig.clearance + delta, 2, 1500);
}

function stepSpeed(delta: number): void {
	slopeConfig.speed = clamp(Math.round((slopeConfig.speed + delta) * 10) / 10, 0.1, slopeSpeedMax());
}

function stepTransit(delta: number): void {
	slopeConfig.transitSpeed = clamp(Math.round((slopeConfig.transitSpeed + delta) * 10) / 10, 1, 15);
}

function stepOverlap(field: 'sideOverlap' | 'forwardOverlap', delta: number): void {
	slopeConfig[field] = clamp(slopeConfig[field] + delta, 10, 90);
}

function toggleLens(id: string): void {
	const selected = slopeConfig.lensIds.includes(id);
	if (selected && slopeConfig.lensIds.length === 1) {
		return;
	}
	slopeConfig.lensIds = selected ? slopeConfig.lensIds.filter((item) => item !== id) : [...slopeConfig.lensIds, id];
}

function flipSurvey(): void {
	if (slopeConfig.vertices.length !== 4) {
		return;
	}
	if (slopeConfig.routeSign === 1 || slopeConfig.routeSign === -1) {
		slopeConfig.routeSign = slopeConfig.routeSign === 1 ? -1 : 1;
		return;
	}
	slopeConfig.flip = !slopeConfig.flip;
}

function pickStart(): void {
	if (slopeConfig.stage !== 'done') {
		return;
	}
	slopeConfig.pickingStart = true;
	slopeConfig.tip = '点击航点设置航线起始点';
}

function trimNumber(value: number): string {
	return value.toFixed(1).replace(/\.0$/, '');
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
.no-takeoff:hover {
	background: #5cadff;
}
.lens-row,
.step-row,
.climb-switch {
	display: flex;
	align-items: center;
	gap: 6px;
	margin-top: 8px;
}
.lens,
.step,
.climb-switch button,
.flip,
.start-point {
	border: 0;
	border-radius: 2px;
	background: #3c3c3c;
	color: #fff;
	cursor: pointer;
}
.lens,
.climb-switch button {
	flex: 1;
	height: 28px;
}
.lens-on,
.climb-switch .on {
	background: #2d8cf0;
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
.field-label {
	color: rgba(255, 255, 255, 0.65);
}
.field-label {
	margin-top: 12px;
}
.flip,
.start-point {
	width: 100%;
	height: 32px;
	margin-top: 12px;
	background: #2d8cf0;
}
.speed-row {
	justify-content: center;
}
.speed-row .step {
	width: 28px;
}
.full-select {
	width: 100%;
	margin-top: 8px;
}
.advanced {
	background: #232323;
	border: 0;
	border-radius: 8px;
	padding: 0 16px 12px;
	.field-label,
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
