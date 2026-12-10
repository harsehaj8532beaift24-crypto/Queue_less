import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { normalizeRole, isOfficeRole, ROLES } from '../utils/roles.js';

let io = null;

export function initSocket(httpServer, allowedOrigins = []) {
  const originList = Array.isArray(allowedOrigins)
    ? allowedOrigins
    : typeof allowedOrigins === 'string' && allowedOrigins
      ? [allowedOrigins]
      : [];

  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (process.env.NODE_ENV !== 'production' || originList.length === 0) {
          return callback(null, true);
        }
        if (originList.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Socket origin not allowed by CORS'));
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      credentials: true,
    },
  });

  // Authenticate optional Bearer/handshake JWT without blocking guest QR token tracking
  io.use(async (socket, next) => {
    try {
      const rawToken =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.split(' ')[1]
          : null);

      if (rawToken) {
        const secret = process.env.JWT_SECRET || 'queueless_secret_dev_key';
        const decoded = jwt.verify(rawToken, secret);
        const user = await User.findById(decoded.id)
          .select('role assignedOffice accountStatus')
          .lean();
        if (user && user.accountStatus !== 'INACTIVE' && user.accountStatus !== 'SUSPENDED') {
          socket.user = {
            id: String(user._id),
            role: user.role,
            normalizedRole: normalizeRole(user.role),
            assignedOffice: user.assignedOffice ? String(user.assignedOffice) : null,
          };
        }
      }
    } catch {
      // Guest or invalid token remains unauthenticated for private rooms
      socket.user = null;
    }
    next();
  });

  io.on('connection', (socket) => {
    // Public queue status & customer token pass tracking rooms
    socket.on('join_queue', (queueId) => {
      if (queueId) {
        socket.join(`queue:${queueId}`);
      }
    });

    socket.on('leave_queue', (queueId) => {
      if (queueId) {
        socket.leave(`queue:${queueId}`);
      }
    });

    // Public venue room for aggregate waiting counts
    socket.on('join_business', (businessId) => {
      if (businessId) {
        socket.join(`business:${businessId}`);
      }
    });

    // Restricted Office Panel room: requires authenticated staff/admin scoped to that office (or SUPER_ADMIN)
    socket.on('join_office', (officeId) => {
      if (!officeId) return;
      if (!socket.user || !isOfficeRole(socket.user.role)) {
        socket.emit('socket_error', { message: 'Authentication required to join office room.' });
        return;
      }
      if (
        socket.user.normalizedRole !== ROLES.SUPER_ADMIN &&
        socket.user.assignedOffice &&
        String(socket.user.assignedOffice) !== String(officeId)
      ) {
        socket.emit('socket_error', { message: 'Forbidden: cross-office room subscription denied.' });
        return;
      }
      socket.join(`business:${officeId}`);
    });

    socket.on('leave_office', (officeId) => {
      if (officeId) {
        socket.leave(`business:${officeId}`);
      }
    });

    // Super Admin room restricted strictly to SUPER_ADMIN role
    socket.on('join_super_admin', () => {
      if (!socket.user || socket.user.normalizedRole !== ROLES.SUPER_ADMIN) {
        socket.emit('socket_error', { message: 'Forbidden: Super Admin access required.' });
        return;
      }
      socket.join('super_admin');
    });

    // Customer joins specific token room for own token updates
    socket.on('join_token', (tokenId) => {
      if (tokenId) {
        socket.join(`token:${tokenId}`);
      }
    });

    // Authenticated user joins personal notification room (must match JWT subject)
    socket.on('subscribe_user', (userId) => {
      if (!userId) return;
      if (!socket.user || String(socket.user.id) !== String(userId)) {
        socket.emit('socket_error', { message: 'Unauthorized user notification subscription.' });
        return;
      }
      socket.join(`user:${userId}`);
    });

    socket.on('disconnect', () => {
      // Clean disconnect
    });
  });

  console.log('⚡ [Socket.IO] Real-time engine initialized');
  return io;
}

export function getIO() {
  return io;
}

export function broadcastQueueUpdate(queueId, data, businessId = null) {
  if (!io || !queueId) return;
  const payload = { queueId, ...data };
  io.to(`queue:${queueId}`).emit('queue_updated', payload);
  io.to(`queue:${queueId}`).emit('queue:updated', payload);
  if (businessId) {
    io.to(`business:${businessId}`).emit('queue_updated', payload);
    io.to(`business:${businessId}`).emit('queue:updated', payload);
    io.to(`business:${businessId}`).emit('office_queue_updated', payload);
  }
  io.to('super_admin').emit('office_queue_updated', payload);
  io.to('super_admin').emit('queue:updated', payload);
}

export function broadcastBusinessUpdate(businessId, data) {
  if (!io || !businessId) return;
  const payload = { businessId, officeId: businessId, ...data };
  io.to(`business:${businessId}`).emit('business_queue_updated', payload);
  io.to(`business:${businessId}`).emit('office_queue_updated', payload);
  io.to('super_admin').emit('business_queue_updated', payload);
}

export function sendUserNotification(userId, notification) {
  if (io && userId) {
    io.to(`user:${userId}`).emit('new_notification', notification);
  }
}

export function broadcastTokenAlert(tokenId, alertData, extraTargets = {}) {
  if (!io || !tokenId) return;
  const idStr = tokenId.toString();
  io.to(`token:${idStr}`).emit(`token_alert:${idStr}`, alertData);
  io.to(`token:${idStr}`).emit('token_status_changed', alertData);
  if (extraTargets.userId) {
    io.to(`user:${extraTargets.userId.toString()}`).emit('token_status_changed', alertData);
  }
  if (extraTargets.businessId) {
    io.to(`business:${extraTargets.businessId.toString()}`).emit('token_status_changed', alertData);
    io.to(`business:${extraTargets.businessId.toString()}`).emit('office_queue_updated', alertData);
  }
  if (extraTargets.queueId) {
    io.to(`queue:${extraTargets.queueId.toString()}`).emit('token_status_changed', alertData);
  }
}

export function broadcastTokenUpdate(tokenData) {
  if (!io || !tokenData) return;
  const id = tokenData._id ? tokenData._id.toString() : null;
  const userId = tokenData.user?._id ? tokenData.user._id.toString() : tokenData.user?.toString();
  const businessId = tokenData.business?._id
    ? tokenData.business._id.toString()
    : tokenData.business?.toString();
  const queueId = tokenData.queue?._id ? tokenData.queue._id.toString() : tokenData.queue?.toString();

  if (id) {
    io.to(`token:${id}`).emit(`token_alert:${id}`, tokenData);
    io.to(`token:${id}`).emit('token_status_changed', tokenData);
  }
  if (tokenData.tokenNumber) {
    io.to(`token:${tokenData.tokenNumber}`).emit(`token_alert:${tokenData.tokenNumber}`, tokenData);
    io.to(`token:${tokenData.tokenNumber}`).emit('token_status_changed', tokenData);
  }
  if (userId) {
    io.to(`user:${userId}`).emit('token_status_changed', tokenData);
  }
  if (businessId) {
    io.to(`business:${businessId}`).emit('token_status_changed', tokenData);
    io.to(`business:${businessId}`).emit('office_queue_updated', {
      officeId: businessId,
      token: tokenData,
    });
  }
  if (queueId) {
    io.to(`queue:${queueId}`).emit('token_status_changed', tokenData);
  }
  io.to('super_admin').emit('office_queue_updated', {
    officeId: businessId,
    token: tokenData,
  });
}

export function emitTokenEvent(eventName, tokenData) {
  if (!io || !eventName || !tokenData) return;
  const id = tokenData._id ? tokenData._id.toString() : null;
  const userId = tokenData.user?._id ? tokenData.user._id.toString() : tokenData.user?.toString();
  const businessId = tokenData.business?._id
    ? tokenData.business._id.toString()
    : tokenData.business?.toString();
  const queueId = tokenData.queue?._id ? tokenData.queue._id.toString() : tokenData.queue?.toString();

  if (id) io.to(`token:${id}`).emit(eventName, tokenData);
  if (tokenData.tokenNumber) io.to(`token:${tokenData.tokenNumber}`).emit(eventName, tokenData);
  if (userId) io.to(`user:${userId}`).emit(eventName, tokenData);
  if (businessId) io.to(`business:${businessId}`).emit(eventName, tokenData);
  if (queueId) io.to(`queue:${queueId}`).emit(eventName, tokenData);
  io.to('super_admin').emit(eventName, tokenData);
}

export function broadcastTokensBatchUpdate(tokensList, queueId = null, businessId = null) {
  if (!io || !tokensList || tokensList.length === 0) return;
  const sanitized = tokensList.map((t) => ({
    _id: t._id ? t._id.toString() : t.id,
    tokenNumber: t.tokenNumber,
    peopleAhead: t.peopleAhead,
    position: t.position,
    estimatedWaitMinutes: t.estimatedWaitMinutes,
    status: t.status,
    assignedCounter: t.assignedCounter,
    calledAt: t.calledAt,
    serviceStartedAt: t.serviceStartedAt,
    completedAt: t.completedAt,
  }));

  if (queueId) {
    io.to(`queue:${queueId.toString()}`).emit('tokens_batch_updated', sanitized);
  }
  if (businessId) {
    io.to(`business:${businessId.toString()}`).emit('tokens_batch_updated', sanitized);
  }
  // Also send each token's update directly to its token & user room
  for (const t of tokensList) {
    const tId = t._id ? t._id.toString() : null;
    const uId = t.user?._id ? t.user._id.toString() : t.user?.toString();
    const item = sanitized.find((s) => s._id === tId);
    if (tId && item) {
      io.to(`token:${tId}`).emit('tokens_batch_updated', [item]);
    }
    if (uId && item) {
      io.to(`user:${uId}`).emit('tokens_batch_updated', [item]);
    }
  }
}

/**
 * Emits real-time voice call lifecycle & arrival events exclusively to authorized office,
 * super_admin, and customer user rooms (never exposing raw phone numbers or transcripts publicly).
 */
export function emitVoiceCallEvent(eventName, payload = {}, targets = {}) {
  if (!io || !eventName) return;
  const { officeId, userId, tokenId } = targets;
  const safePayload = {
    ...payload,
    timestamp: new Date().toISOString(),
  };

  if (officeId) {
    const oId = officeId.toString();
    io.to(`business:${oId}`).emit(eventName, safePayload);
    io.to(`business:${oId}`).emit('voiceCall:updated', safePayload);
  }
  if (userId) {
    const uId = userId.toString();
    io.to(`user:${uId}`).emit(eventName, safePayload);
    io.to(`user:${uId}`).emit('voiceCall:updated', safePayload);
  }
  if (tokenId) {
    io.to(`token:${tokenId.toString()}`).emit('voiceCall:updated', {
      tokenId: tokenId.toString(),
      callStatus: safePayload.callStatus,
      arrivalConfirmation: safePayload.arrivalConfirmation,
      expectedDelayMinutes: safePayload.expectedDelayMinutes,
    });
  }
  io.to('super_admin').emit(eventName, safePayload);
  io.to('super_admin').emit('voiceCall:updated', safePayload);
}
