import { Router } from 'express';
import { DeviceGroupController, BluetoothGroupController } from '../controllers/deviceGroup.controller.js';
import { auth } from '../middleware/auth.js';

const groupRouter = controller => {
  const router = Router();
  router.use(auth);
  router.get('/', controller.list);
  router.post('/', controller.save);
  router.put('/:id', controller.save);
  router.delete('/:id', controller.remove);
  return router;
};

export const bluetoothGroupRoutes = groupRouter(BluetoothGroupController);
export default groupRouter(DeviceGroupController);
