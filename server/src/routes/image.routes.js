import { Router } from 'express';
import { getImage } from '../controllers/image.controller.js';
import { idParamSchema, validate } from '../schemas/middleware/validate.js';

const router = Router();

router.get('/:id', validate({ params: idParamSchema }), getImage);

export default router;
