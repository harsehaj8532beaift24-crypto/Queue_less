import express from 'express';
import {
  getBusinessAnalytics,
  getPlatformAnalytics,
  getBusinessPredictionModel,
  getBusinessQueueIntelligence,
} from '../controllers/analyticsController.js';

const router = express.Router();

router.get('/overview', getBusinessAnalytics);
router.get('/platform', getPlatformAnalytics);
router.get('/prediction-model', getBusinessPredictionModel);
router.get('/intelligence', getBusinessQueueIntelligence);

export default router;
