import { io } from 'socket.io-client';

const isBrowser = typeof window !== 'undefined';
const configuredApiUrl =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL)
    ? String(import.meta.env.VITE_API_URL).trim().replace(/\/+$/, '')
    : '';
const configuredSocketUrl =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SOCKET_URL)
    ? String(import.meta.env.VITE_SOCKET_URL).trim().replace(/\/+$/, '')
    : '';

const API_BASE = configuredApiUrl
  ? `${configuredApiUrl.replace(/\/api$/i, '')}/api`
  : (isBrowser ? '/api' : 'http://localhost:5000/api');
const SOCKET_URL = configuredSocketUrl || (configuredApiUrl
  ? configuredApiUrl.replace(/\/api$/i, '')
  : (isBrowser ? window.location.origin : 'http://localhost:5000'));

function ensureBackendConfigured() {
  if (import.meta.env?.PROD && !configuredApiUrl) {
    throw new Error('Backend URL missing. Set VITE_API_URL in Vercel and redeploy.');
  }
}

async function readApiResponse(res) {
  if (!res.headers.get('content-type')?.includes('application/json')) {
    throw new Error(`Backend returned a non-JSON response (HTTP ${res.status}). Check VITE_API_URL and backend deployment.`);
  }
  return res.json();
}

function getAuthHeaders() {
  const isOfficeRoute = isBrowser && window.location.pathname.startsWith('/office');
  const token = isOfficeRoute
    ? localStorage.getItem('queueless_office_token') || localStorage.getItem('queueless_auth_token')
    : localStorage.getItem('queueless_auth_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function request(endpoint, options = {}) {
  ensureBackendConfigured();
  const url = `${API_BASE}${endpoint}`;
  const config = {
    ...options,
    headers: {
      ...getAuthHeaders(),
      ...(options.headers || {}),
    },
  };

  try {
    const res = await fetch(url, config);
    const data = await readApiResponse(res);
    if (!res.ok) {
      throw new Error(data.message || `HTTP ${res.status}: ${res.statusText}`);
    }
    return data;
  } catch (err) {
    console.warn(`[API] Request failed on ${endpoint}:`, err.message);
    throw err;
  }
}

// Authentication API
export const authApi = {
  login: (email, password, options = {}) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, ...options }),
    }),
  register: (userData) =>
    request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(userData),
    }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  getMe: () => request('/auth/me'),
  updateProfile: (userData) =>
    request('/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(userData),
    }),
  changePassword: (passwordData) =>
    request('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(passwordData),
    }),
  forgotPassword: (email) =>
    request('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token, newPassword) =>
    request('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    }),
  requestOtp: (email) =>
    request('/auth/otp/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  verifyOtp: (email, otp) =>
    request('/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    }),
};

// Customer Phone Verification & AI Voice Reminder Consent API
export const customerApi = {
  sendPhoneOtp: (phoneNumber, countryCode = '+91') =>
    request('/customer/phone/send-otp', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber, countryCode }),
    }),
  verifyPhoneOtp: (otp) =>
    request('/customer/phone/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ otp }),
    }),
  updatePhone: (phoneNumber, countryCode = '+91') =>
    request('/customer/phone', {
      method: 'PATCH',
      body: JSON.stringify({ phoneNumber, countryCode }),
    }),
  updateVoiceConsent: (voiceReminderConsent) =>
    request('/customer/voice-consent', {
      method: 'PATCH',
      body: JSON.stringify({ voiceReminderConsent }),
    }),
};

// Businesses & Venues API
export const businessApi = {
  getAll: (category = 'all', search = '') => {
    const params = new URLSearchParams();
    if (category && category !== 'all') params.append('category', category);
    if (search) params.append('search', search);
    return request(`/businesses?${params.toString()}`);
  },
  getById: (id) => request(`/businesses/${id}`),
};

// Queues API
export const queueApi = {
  getQueues: (businessId) => {
    const query = businessId ? `?businessId=${businessId}` : '';
    return request(`/queues${query}`);
  },
  getStatus: (queueId) => request(`/queues/${queueId}/status`),
  join: (queueId, bookingData) =>
    request(`/queues/${queueId}/join`, {
      method: 'POST',
      body: JSON.stringify(bookingData),
    }),
  callNext: (queueId) =>
    request(`/queues/${queueId}/next`, {
      method: 'POST',
    }),
  updateCounters: (queueId, activeCounters) =>
    request(`/queues/${queueId}/counters`, {
      method: 'PATCH',
      body: JSON.stringify({ activeCounters }),
    }),
};

// Tokens API
export const tokenApi = {
  getMyTokens: (phone = '', tokenIds = '') => {
    const params = new URLSearchParams();
    if (phone) params.append('phone', phone);
    if (tokenIds) params.append('tokenIds', tokenIds);
    const query = params.toString() ? `?${params.toString()}` : '';
    return request(`/tokens/my${query}`);
  },
  getBusinessTokens: (businessId) => request(`/tokens/business/${businessId}`),
  getPublic: (tokenId, hash = '') => {
    const q = hash ? `?hash=${encodeURIComponent(hash)}` : '';
    return request(`/tokens/${encodeURIComponent(tokenId)}/public${q}`);
  },
  cancel: (tokenId) =>
    request(`/tokens/${tokenId}/cancel`, {
      method: 'PATCH',
    }),
  pushBack: (tokenId, delayMins = 10) =>
    request(`/tokens/${tokenId}/pushback`, {
      method: 'PATCH',
      body: JSON.stringify({ delayMins }),
    }),
  updateStatus: (tokenId, status) =>
    request(`/tokens/${tokenId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  getPriorityRequests: (businessId = '') => {
    const q = businessId ? `?businessId=${encodeURIComponent(businessId)}` : '';
    return request(`/tokens/priority/requests${q}`);
  },
  reviewPriority: (tokenId, action, reason = '') =>
    request(`/tokens/${encodeURIComponent(tokenId)}/priority`, {
      method: 'PATCH',
      body: JSON.stringify({ action, reason }),
    }),
  verifyQR: (payload) =>
    request('/qr/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

// QR Verification & Queue Action API
export const qrApi = {
  verify: (payload) =>
    request('/qr/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  viewPublic: (ref) => request(`/qr/view/${encodeURIComponent(ref)}`),
  executeAction: (tokenId, action, businessId) =>
    request('/qr/action', {
      method: 'POST',
      body: JSON.stringify({ tokenId, action, businessId }),
    }),
};

// Analytics API
export const analyticsApi = {
  getOverview: (businessId) => request(`/analytics/overview?businessId=${businessId}`),
  getPlatform: () => request('/analytics/platform'),
  getPredictionModel: (businessId) =>
    request(`/analytics/prediction-model?businessId=${encodeURIComponent(businessId)}`),
  getIntelligence: (businessId) =>
    request(`/analytics/intelligence?businessId=${encodeURIComponent(businessId)}`),
};

// Notifications API
export const notificationApi = {
  getMy: () => request('/notifications/my'),
  clearAll: () => request('/notifications/clear', { method: 'DELETE' }),
};

// ==========================================================================
// Dedicated Office Management Panel API (isolated office session token)
// ==========================================================================
function getOfficeAuthHeaders() {
  const token = localStorage.getItem('queueless_office_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function officeRequest(endpoint, options = {}) {
  ensureBackendConfigured();
  const url = `${API_BASE}${endpoint}`;
  const config = {
    ...options,
    headers: {
      ...getOfficeAuthHeaders(),
      ...(options.headers || {}),
    },
  };

  const res = await fetch(url, config);
  const data = await readApiResponse(res);
  if (!res.ok) {
    const err = new Error(data.message || `HTTP ${res.status}: ${res.statusText}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const officeApi = {
  login: (email, password) =>
    officeRequest('/auth/office-login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  getMe: () => officeRequest('/office/me'),
  getSuperStats: () => officeRequest('/office/super-stats'),
  getOffices: () => officeRequest('/office/offices'),
  getOfficeById: (officeId) => officeRequest(`/office/offices/${officeId}`),
  createOffice: (payload) =>
    officeRequest('/office/offices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateOffice: (officeId, payload) =>
    officeRequest(`/office/offices/${officeId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  toggleOfficeStatus: (officeId, status) =>
    officeRequest(`/office/offices/${officeId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  assignOfficeAdmin: (officeId, payload) =>
    officeRequest(`/office/offices/${officeId}/admin`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getOfficeAdmins: () => officeRequest('/office/admins'),
  resetOfficeAdminAccess: (userId) =>
    officeRequest(`/office/admins/${userId}/reset-access`, {
      method: 'POST',
    }),
  getDashboard: (officeId) => {
    const q = officeId ? `?officeId=${encodeURIComponent(officeId)}` : '';
    return officeRequest(`/office/dashboard${q}`);
  },
  getAnalytics: (officeId, range = '7d') => {
    const params = new URLSearchParams();
    if (officeId) params.set('officeId', officeId);
    if (range) params.set('range', range);
    return officeRequest(`/office/analytics?${params.toString()}`);
  },
  getQueue: (officeId, filters = {}) => {
    const params = new URLSearchParams();
    if (officeId) params.set('officeId', officeId);
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') params.set(k, v);
    });
    return officeRequest(`/office/queue?${params.toString()}`);
  },
  callNext: (payload) =>
    officeRequest('/office/queue/call-next', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  callToken: (tokenId, payload = {}) =>
    officeRequest(`/office/tokens/${tokenId}/call`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  issueWalkIn: (payload) =>
    officeRequest('/office/tokens/walk-in', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  recallToken: (tokenId, payload = {}) =>
    officeRequest(`/office/tokens/${tokenId}/recall`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  serveToken: (tokenId, payload = {}) =>
    officeRequest(`/office/tokens/${tokenId}/serve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  completeToken: (tokenId, payload = {}) =>
    officeRequest(`/office/tokens/${tokenId}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  skipToken: (tokenId, payload = {}) =>
    officeRequest(`/office/tokens/${tokenId}/skip`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelToken: (tokenId, payload = {}) =>
    officeRequest(`/office/tokens/${tokenId}/cancel`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  requeueToken: (tokenId, payload = {}) =>
    officeRequest(`/office/tokens/${tokenId}/requeue`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reviewPriority: (tokenId, action, reason = '') =>
    officeRequest(`/office/tokens/${tokenId}/priority`, {
      method: 'PATCH',
      body: JSON.stringify({ action, reason }),
    }),
  getServices: (officeId) => {
    const q = officeId ? `?officeId=${encodeURIComponent(officeId)}` : '';
    return officeRequest(`/office/services${q}`);
  },
  createService: (payload) =>
    officeRequest('/office/services', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateService: (serviceId, payload) =>
    officeRequest(`/office/services/${serviceId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  toggleService: (serviceId, officeId) =>
    officeRequest(`/office/services/${serviceId}/toggle${officeId ? `?officeId=${encodeURIComponent(officeId)}` : ''}`, {
      method: 'PATCH',
    }),
  deleteService: (serviceId, officeId) =>
    officeRequest(`/office/services/${serviceId}${officeId ? `?officeId=${encodeURIComponent(officeId)}` : ''}`, {
      method: 'DELETE',
    }),
  getStaff: (officeId) => {
    const q = officeId ? `?officeId=${encodeURIComponent(officeId)}` : '';
    return officeRequest(`/office/staff${q}`);
  },
  createStaff: (payload) =>
    officeRequest('/office/staff', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateStaff: (staffId, payload) =>
    officeRequest(`/office/staff/${staffId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteStaff: (staffId, officeId) =>
    officeRequest(`/office/staff/${staffId}${officeId ? `?officeId=${encodeURIComponent(officeId)}` : ''}`, {
      method: 'DELETE',
    }),
  getStaffTokens: (staffId, officeId) =>
    officeRequest(`/office/staff/${staffId}/tokens${officeId ? `?officeId=${encodeURIComponent(officeId)}` : ''}`),
  getCounters: (officeId) => {
    const q = officeId ? `?officeId=${encodeURIComponent(officeId)}` : '';
    return officeRequest(`/office/counters${q}`);
  },
  createCounter: (payload) =>
    officeRequest('/office/counters', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCounter: (counterId, payload) =>
    officeRequest(`/office/counters/${counterId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteCounter: (counterId, officeId) =>
    officeRequest(`/office/counters/${counterId}${officeId ? `?officeId=${encodeURIComponent(officeId)}` : ''}`, {
      method: 'DELETE',
    }),
  getHistory: (officeId, filters = {}) => {
    const params = new URLSearchParams();
    if (officeId) params.set('officeId', officeId);
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
    return officeRequest(`/office/history?${params.toString()}`);
  },
  getAuditLogs: (officeId) => {
    const q = officeId ? `?officeId=${encodeURIComponent(officeId)}` : '';
    return officeRequest(`/office/audit-logs${q}`);
  },
  getFeedback: (officeId) => {
    const q = officeId ? `?officeId=${encodeURIComponent(officeId)}` : '';
    return officeRequest(`/office/feedback${q}`);
  },
  getEmailLogs: (officeId) => {
    const q = officeId ? `?officeId=${encodeURIComponent(officeId)}` : '';
    return officeRequest(`/office/email-logs${q}`);
  },
  getEmailStatus: () => officeRequest('/office/email-status'),
  getAiIntelligence: (officeId) => {
    const q = officeId ? `?officeId=${encodeURIComponent(officeId)}` : '';
    return officeRequest(`/office/ai-intelligence${q}`);
  },
  getUsers: (filters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') params.set(k, v);
    });
    const qs = params.toString();
    return officeRequest(`/office/users${qs ? `?${qs}` : ''}`);
  },
  createUser: (payload) =>
    officeRequest('/office/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (userId, payload) =>
    officeRequest(`/office/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  toggleUserStatus: (userId, accountStatus) =>
    officeRequest(`/office/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ accountStatus }),
    }),
  deleteUser: (userId) =>
    officeRequest(`/office/users/${userId}`, {
      method: 'DELETE',
    }),
  getUserTokens: (userId) => officeRequest(`/office/users/${userId}/tokens`),

  // AI Customer Voice Calling Endpoints
  getVoiceCalls: (officeId, filters = {}) => {
    const params = new URLSearchParams();
    if (officeId) params.set('officeId', officeId);
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') params.set(k, v);
    });
    return officeRequest(`/office/voice-calls?${params.toString()}`);
  },
  getVoiceCallStats: (officeId) =>
    officeRequest(`/office/voice-calls/statistics${officeId ? `?officeId=${encodeURIComponent(officeId)}` : ''}`),
  getVoiceCallById: (id, officeId) =>
    officeRequest(`/office/voice-calls/${id}${officeId ? `?officeId=${encodeURIComponent(officeId)}` : ''}`),
  getVoiceCallTranscript: (id, officeId) =>
    officeRequest(`/office/voice-calls/${id}/transcript${officeId ? `?officeId=${encodeURIComponent(officeId)}` : ''}`),
  initiateVoiceCall: (tokenId, officeId) =>
    officeRequest(`/office/voice-calls/${tokenId}/initiate`, {
      method: 'POST',
      body: JSON.stringify(officeId ? { officeId } : {}),
    }),
  retryVoiceCall: (callRecordId, officeId) =>
    officeRequest(`/office/voice-calls/${callRecordId}/retry`, {
      method: 'POST',
      body: JSON.stringify(officeId ? { officeId } : {}),
    }),
  sendBookingSms: (tokenId, officeId) =>
    officeRequest(`/office/voice-calls/${tokenId}/sms`, {
      method: 'POST',
      body: JSON.stringify(officeId ? { officeId } : {}),
    }),
  updateVoiceSettings: (officeId, payload) =>
    officeRequest('/office/voice-calls/settings', {
      method: 'PATCH',
      body: JSON.stringify({ ...(officeId ? { officeId } : {}), ...payload }),
    }),
};

// Real-Time Socket.IO Client Factory
let socketInstance = null;
export function getSocket() {
  const token =
    (typeof window !== 'undefined' &&
      (window.location.pathname.startsWith('/office')
        ? localStorage.getItem('queueless_office_token')
        : localStorage.getItem('queueless_auth_token'))) ||
    localStorage.getItem('queueless_office_token') ||
    localStorage.getItem('queueless_auth_token') ||
    '';

  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1000,
      auth: token ? { token } : undefined,
    });
  } else if (token && socketInstance.auth?.token !== token) {
    socketInstance.auth = { token };
    if (socketInstance.connected) {
      socketInstance.disconnect().connect();
    }
  }
  return socketInstance;
}
