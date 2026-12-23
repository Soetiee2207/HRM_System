import { Router } from 'express';
import { authenticate } from '../../middlewares/auth.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { getRealtimeSnapshot } from './realtime.service';

export const realtimeRouter = Router();

realtimeRouter.use(authenticate);

realtimeRouter.get(
  '/pulse',
  asyncHandler(async (_req, res) => {
    const snapshot = await getRealtimeSnapshot();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      success: true,
      data: snapshot,
    });
  })
);
