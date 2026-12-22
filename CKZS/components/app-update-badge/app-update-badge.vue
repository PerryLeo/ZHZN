<template>
    <view v-if="appUpdateState.hasOptionalUpdate" class="update-badge">
        <view class="update-dot"></view>
        <text>有新版本</text>
    </view>
</template>

<script setup>
import { appUpdateState } from '@/common/appUpdate.js';
</script>

<style scoped>
.update-badge {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    margin-right: 16rpx;
    padding: 4rpx 14rpx;
    border-radius: 24rpx;
    background: #FFF1E6;
    color: #B9490B;
    font-size: 22rpx;
    font-weight: 500;
    line-height: 32rpx;
    white-space: nowrap;
}

.update-dot {
    width: 10rpx;
    height: 10rpx;
    margin-right: 8rpx;
    border-radius: 50%;
    background: #FF642D;
}
</style>
