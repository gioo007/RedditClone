import { Router } from 'express';
import { getNotifications, postRead, postReadAll } from '../controllers/notification.controller.js';
import { requireAuth } from '../schemas/middleware/auth.js';
import {
  cursorPaginationQuerySchema,
  idParamSchema,
  validate,
} from '../schemas/middleware/validate.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate({ query: cursorPaginationQuerySchema }), getNotifications);
router.post('/read-all', postReadAll);
router.post('/:id/read', validate({ params: idParamSchema }), postRead);

export default router;
