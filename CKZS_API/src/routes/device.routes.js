import { trackActivity } from '../services/deviceActivity.js';
import { Router } from 'express';
import { DeviceController } from '../controllers/device.controller.js';
import { auth } from '../middleware/auth.js';

const router = Router();

router.post('/command', auth, trackActivity(DeviceController.sendCommand));
router.post('/batchCommand', auth, trackActivity(DeviceController.batchCommand));
router.post('/batchQueryStatus', auth, trackActivity(DeviceController.batchQueryStatus));

export default router;
