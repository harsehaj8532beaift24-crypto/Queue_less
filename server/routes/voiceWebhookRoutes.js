import express from 'express';
import {
  handleTwilioStatusWebhook,
  handleTwilioResponseWebhook,
} from '../controllers/voiceController.js';

const router = express.Router();

// Signed Twilio telephony provider webhooks
router.post('/status', handleTwilioStatusWebhook);
router.post('/response', handleTwilioResponseWebhook);

export default router;
