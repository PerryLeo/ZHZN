import { Router } from 'express';
import userRoutes from './user.routes.js';
import deviceRoutes from './device.routes.js';
import adminRoutes from './admin.routes.js';
import deviceGroupRoutes, { bluetoothGroupRoutes } from './deviceGroup.routes.js';
import otaRoutes from './ota.routes.js';
import appReleaseRoutes from './appRelease.routes.js';

const router = Router();

// 挂载各模块路由
router.use('/users', userRoutes);
router.use('/devices', deviceRoutes);
router.use('/admin', adminRoutes);
router.use('/device-groups', deviceGroupRoutes);
router.use('/bluetooth-device-groups', bluetoothGroupRoutes);
router.use('/ota', otaRoutes);
router.use('/app', appReleaseRoutes);

// 后续可扩展更多模块，例如:
// router.use('/orders', orderRoutes);
// router.use('/products', productRoutes);

export default router;
