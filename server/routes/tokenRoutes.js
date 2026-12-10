import express from 'express';
import {
  getMyTokens,
  getBusinessTokens,
  getTokenById,
  getPublicToken,
  cancelToken,
  pushBack,
  changeTokenStatus,
  reviewPriority,
  getPriorityRequests,
  submitTokenFeedback,
} from '../controllers/tokenController.js';
import { verifyQR } from '../controllers/qrController.js';
import { verifyToken, optionalToken, requireRole } from '../middleware/auth.js';

const router = express.Router();

router.get('/my', verifyToken, getMyTokens);
router.get('/business/:businessId', verifyToken, requireRole('staff', 'admin'), getBusinessTokens);
router.get('/priority/requests', optionalToken, getPriorityRequests);
router.get('/:tokenId/public', getPublicToken);
router.get('/public/:tokenId', getPublicToken);
router.get('/:tokenId', verifyToken, getTokenById);
router.patch('/:tokenId/cancel', verifyToken, cancelToken);
router.patch('/:tokenId/pushback', pushBack);
router.patch('/:tokenId/status', verifyToken, requireRole('staff', 'admin'), changeTokenStatus);
router.patch('/:tokenId/priority', optionalToken, reviewPriority);
router.post('/:tokenId/feedback', optionalToken, submitTokenFeedback);
router.post('/verify-qr', optionalToken, verifyQR);

export default router;
