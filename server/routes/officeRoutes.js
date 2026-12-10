import express from 'express';
import {
  getOfficeProfile,
  getOfficeDashboard,
  getOfficeQueue,
  officeCallNext,
  officeCallSpecificToken,
  officeRecallToken,
  officeServeToken,
  officeCompleteToken,
  officeSkipToken,
  officeCancelToken,
  officeRequeueToken,
  officeIssueWalkInToken,
  officeReviewPriority,
  getOfficeServices,
  createOfficeService,
  updateOfficeService,
  toggleOfficeService,
  deleteOfficeService,
  getOfficeStaff,
  createOfficeStaff,
  updateOfficeStaff,
  deleteOfficeStaff,
  getStaffTokenHistory,
  getOfficeCounters,
  createOfficeCounter,
  updateOfficeCounter,
  deleteOfficeCounter,
  getOfficeAnalytics,
  getOfficeHistory,
  getOfficeAuditLogs,
  getOffices,
  getOfficeById,
  createOffice,
  updateOfficeDetails,
  toggleOfficeStatus,
  assignOfficeAdmin,
  getOfficeAdmins,
  resetOfficeAdminAccess,
  getSuperAdminStats,
  getOfficeFeedback,
  getOfficeEmailLogs,
  getOfficeEmailStatus,
  getAdminUsers,
  createAdminUser,
  updateAdminUser,
  toggleAdminUserStatus,
  deleteAdminUser,
  getAdminUserTokens,
  getOfficeAiIntelligence,
} from '../controllers/officeController.js';
import {
  getOfficeVoiceCalls,
  getOfficeVoiceCallStatistics,
  getOfficeVoiceCallById,
  getOfficeVoiceCallTranscript,
  initiateOfficeVoiceCall,
  retryOfficeVoiceCall,
  sendOfficeBookingSms,
  updateOfficeVoiceSettings,
} from '../controllers/voiceController.js';
import { verifyToken, requireRole, resolveOfficeScope } from '../middleware/auth.js';

const router = express.Router();

const ANY_OFFICE_ROLE = ['OFFICE_STAFF', 'OFFICE_ADMIN', 'SUPER_ADMIN'];
const ADMIN_ROLES = ['OFFICE_ADMIN', 'SUPER_ADMIN'];
const SUPER_ONLY = ['SUPER_ADMIN'];

// All /api/office routes require a valid JWT and an Office Role
router.use(verifyToken, requireRole(...ANY_OFFICE_ROLE));

// Profile & Office Context
router.get('/me', getOfficeProfile);

// Super Admin System-Wide Endpoints
router.get('/super-stats', requireRole(...SUPER_ONLY), getSuperAdminStats);

// Offices Management
router.get('/offices', resolveOfficeScope, getOffices);
router.get('/offices/:officeId', resolveOfficeScope, getOfficeById);
router.post('/offices', requireRole(...SUPER_ONLY), createOffice);
router.patch('/offices/:officeId', requireRole(...ADMIN_ROLES), resolveOfficeScope, updateOfficeDetails);
router.patch('/offices/:officeId/status', requireRole(...SUPER_ONLY), toggleOfficeStatus);
router.patch('/offices/:officeId/admin', requireRole(...SUPER_ONLY), assignOfficeAdmin);

// Office Administrators Management (SUPER_ADMIN only)
router.get('/admins', requireRole(...SUPER_ONLY), getOfficeAdmins);
router.post('/admins/:userId/reset-access', requireRole(...SUPER_ONLY), resetOfficeAdminAccess);

// Dashboard & Analytics
router.get('/dashboard', resolveOfficeScope, getOfficeDashboard);
router.get('/analytics', resolveOfficeScope, getOfficeAnalytics);
router.get('/history', resolveOfficeScope, getOfficeHistory);
router.get('/audit-logs', resolveOfficeScope, getOfficeAuditLogs);
router.get('/feedback', resolveOfficeScope, getOfficeFeedback);
router.get('/email-logs', resolveOfficeScope, getOfficeEmailLogs);
router.get('/email-status', requireRole(...ADMIN_ROLES), getOfficeEmailStatus);
router.get('/ai-intelligence', resolveOfficeScope, getOfficeAiIntelligence);

// Live Queue Operations
router.get('/queue', resolveOfficeScope, getOfficeQueue);
router.post('/queue/call-next', resolveOfficeScope, officeCallNext);
router.post('/tokens/walk-in', resolveOfficeScope, officeIssueWalkInToken);
router.post('/tokens/:tokenId/call', resolveOfficeScope, officeCallSpecificToken);
router.post('/tokens/:tokenId/recall', resolveOfficeScope, officeRecallToken);
router.post('/tokens/:tokenId/serve', resolveOfficeScope, officeServeToken);
router.post('/tokens/:tokenId/complete', resolveOfficeScope, officeCompleteToken);
router.post('/tokens/:tokenId/skip', resolveOfficeScope, officeSkipToken);
router.post('/tokens/:tokenId/cancel', resolveOfficeScope, officeCancelToken);
router.post('/tokens/:tokenId/requeue', resolveOfficeScope, officeRequeueToken);
router.patch('/tokens/:tokenId/priority', resolveOfficeScope, officeReviewPriority);

// Services Management
router.get('/services', resolveOfficeScope, getOfficeServices);
router.post('/services', requireRole(...ADMIN_ROLES), resolveOfficeScope, createOfficeService);
router.patch('/services/:serviceId', requireRole(...ADMIN_ROLES), resolveOfficeScope, updateOfficeService);
router.patch('/services/:serviceId/toggle', requireRole(...ADMIN_ROLES), resolveOfficeScope, toggleOfficeService);
router.delete('/services/:serviceId', requireRole(...ADMIN_ROLES), resolveOfficeScope, deleteOfficeService);

// Staff Management
router.get('/staff', resolveOfficeScope, getOfficeStaff);
router.post('/staff', requireRole(...ADMIN_ROLES), resolveOfficeScope, createOfficeStaff);
router.patch('/staff/:staffId', requireRole(...ADMIN_ROLES), resolveOfficeScope, updateOfficeStaff);
router.delete('/staff/:staffId', requireRole(...ADMIN_ROLES), resolveOfficeScope, deleteOfficeStaff);
router.get('/staff/:staffId/tokens', resolveOfficeScope, getStaffTokenHistory);

// Counter Management
router.get('/counters', resolveOfficeScope, getOfficeCounters);
router.post('/counters', requireRole(...ADMIN_ROLES), resolveOfficeScope, createOfficeCounter);
router.patch('/counters/:counterId', resolveOfficeScope, updateOfficeCounter);
router.delete('/counters/:counterId', requireRole(...ADMIN_ROLES), resolveOfficeScope, deleteOfficeCounter);

// Admin User Management (Restricted to Admins & Super Admins)
router.get('/users', requireRole(...ADMIN_ROLES), getAdminUsers);
router.post('/users', requireRole(...ADMIN_ROLES), createAdminUser);
router.patch('/users/:userId', requireRole(...ADMIN_ROLES), updateAdminUser);
router.patch('/users/:userId/status', requireRole(...ADMIN_ROLES), toggleAdminUserStatus);
router.delete('/users/:userId', requireRole(...ADMIN_ROLES), deleteAdminUser);
router.get('/users/:userId/tokens', requireRole(...ADMIN_ROLES), getAdminUserTokens);

// AI Customer Voice Calling (Office-scoped, role-authorized)
router.get('/voice-calls', resolveOfficeScope, getOfficeVoiceCalls);
router.get('/voice-calls/statistics', resolveOfficeScope, getOfficeVoiceCallStatistics);
router.patch('/voice-calls/settings', requireRole(...ADMIN_ROLES), resolveOfficeScope, updateOfficeVoiceSettings);
router.get('/voice-calls/:id', resolveOfficeScope, getOfficeVoiceCallById);
router.get('/voice-calls/:id/transcript', resolveOfficeScope, getOfficeVoiceCallTranscript);
router.post('/voice-calls/:tokenId/initiate', resolveOfficeScope, initiateOfficeVoiceCall);
router.post('/voice-calls/:tokenId/sms', resolveOfficeScope, sendOfficeBookingSms);
router.post('/voice-calls/:id/retry', resolveOfficeScope, retryOfficeVoiceCall);

export default router;
