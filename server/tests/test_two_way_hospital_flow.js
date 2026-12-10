import http from 'http';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { io as ioClient } from 'socket.io-client';

import { connectDB, closeDatabaseConnection } from '../config/db.js';
import { initSocket } from '../services/socketService.js';
import { errorHandler } from '../middleware/errorHandler.js';
import authRoutes from '../routes/authRoutes.js';
import businessRoutes from '../routes/businessRoutes.js';
import serviceRoutes from '../routes/serviceRoutes.js';
import queueRoutes from '../routes/queueRoutes.js';
import tokenRoutes from '../routes/tokenRoutes.js';
import qrRoutes from '../routes/qrRoutes.js';
import analyticsRoutes from '../routes/analyticsRoutes.js';
import notificationRoutes from '../routes/notificationRoutes.js';
import officeRoutes from '../routes/officeRoutes.js';

import Business from '../models/Business.js';
import Queue from '../models/Queue.js';
import EmailLog from '../models/EmailLog.js';
import { setEmailTransportOverride } from '../services/emailService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

let passed = 0;
let failed = 0;

function assert(cond, label) {
  if (cond) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

async function waitFor(predicate, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return true;
    await new Promise((r) => setTimeout(r, 60));
  }
  return false;
}

async function run() {
  console.log('\n======================================================');
  console.log('🏥 QueueLess Two-Way Hospital & Customer Workflow Test');
  console.log('======================================================\n');

  await connectDB();

  // Enable optional SERVING email and mock transport to capture all emails
  process.env.EMAIL_ON_SERVING = 'true';
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'hospital@queueless.local';
  process.env.SMTP_PASS = 'mock-secret';
  process.env.EMAIL_FROM = 'hospital@queueless.local';

  const sentEmails = [];
  setEmailTransportOverride({
    verify: async () => true,
    sendMail: async (mail) => {
      sentEmails.push(mail);
      return { messageId: `<hosp-${Date.now()}@queueless.local>` };
    },
  });

  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/businesses', businessRoutes);
  app.use('/api/services', serviceRoutes);
  app.use('/api/queues', queueRoutes);
  app.use('/api/tokens', tokenRoutes);
  app.use('/api/qr', qrRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/office', officeRoutes);
  app.use(errorHandler);

  const httpServer = http.createServer(app);
  initSocket(httpServer);
  await new Promise((r) => httpServer.listen(0, '127.0.0.1', r));
  const port = httpServer.address().port;
  const BASE = `http://127.0.0.1:${port}/api`;
  const SOCKET_URL = `http://127.0.0.1:${port}`;

  const api = async (p, opts = {}, token = null) => {
    const res = await fetch(`${BASE}${p}`, {
      ...opts,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opts.headers || {}),
      },
    });
    const data = await res.json();
    return { status: res.status, data };
  };

  try {
    // 1. Login Hospital Admin, Hospital Staff (Pediatrics), Office Staff (OPD), and Customer
    const [hospAdminLogin, hospStaffLogin, opdStaffLogin, custLogin] = await Promise.all([
      api('/auth/office-login', { method: 'POST', body: JSON.stringify({ email: 'hospitaladmin@queueless.com', password: 'password123' }) }),
      api('/auth/office-login', { method: 'POST', body: JSON.stringify({ email: 'hospitalstaff@queueless.com', password: 'password123' }) }),
      api('/auth/office-login', { method: 'POST', body: JSON.stringify({ email: 'officestaff@queueless.com', password: 'password123' }) }),
      api('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'customer@queueless.com', password: 'password123' }) }),
    ]);

    assert(hospAdminLogin.status === 200 && hospAdminLogin.data.data?.user?.role === 'HOSPITAL_ADMIN', 'HOSPITAL_ADMIN login succeeds');
    assert(hospStaffLogin.status === 200 && hospStaffLogin.data.data?.user?.role === 'HOSPITAL_STAFF', 'HOSPITAL_STAFF login succeeds');

    const hospAdminToken = hospAdminLogin.data.data.token;
    const hospStaffToken = hospStaffLogin.data.data.token;
    const opdStaffToken = opdStaffLogin.data.data.token;
    const custToken = custLogin.data.data.token;
    const custUser = custLogin.data.data.user;

    const apollo = await Business.findOne({ officeCode: 'OFF-APOLLO-01' });
    const bank = await Business.findOne({ officeCode: 'OFF-BANK-02' });
    const queues = await Queue.find({ business: apollo._id }).populate('service');
    const pedQueue = queues.find((q) => q.service?.prefix === 'PED');
    const opdQueue = queues.find((q) => q.service?.prefix === 'OPD');

    // 2. Connect Two-Way Socket.IO Clients (Hospital Panel & Customer Dashboard)
    const hospitalSocket = ioClient(SOCKET_URL, {
      transports: ['websocket'],
      auth: { token: hospAdminToken },
    });
    const customerSocket = ioClient(SOCKET_URL, {
      transports: ['websocket'],
      auth: { token: custToken },
    });
    await Promise.all([
      new Promise((r) => hospitalSocket.on('connect', r)),
      new Promise((r) => customerSocket.on('connect', r)),
    ]);

    hospitalSocket.emit('join_office', apollo._id.toString());
    customerSocket.emit('subscribe_user', custUser._id.toString());
    customerSocket.emit('join_queue', pedQueue._id.toString());

    const hospitalEvents = [];
    const customerEvents = [];
    ['token:created', 'queue:updated', 'token:called', 'token:serving', 'token:completed', 'token:skipped', 'token:cancelled'].forEach((ev) => {
      hospitalSocket.on(ev, (payload) => hospitalEvents.push({ ev, payload }));
      customerSocket.on(ev, (payload) => customerEvents.push({ ev, payload }));
    });

    // STEP 1: Customer Books Token -> WAITING
    console.log('\nStep 1: Patient Books Token -> Appears in Hospital Panel');
    const dashBefore = await api('/office/dashboard', {}, hospAdminToken);
    const waitingBefore = dashBefore.data.data.stats.currentlyWaiting;

    const bookRes = await api(`/queues/${pedQueue._id}/join`, {
      method: 'POST',
      body: JSON.stringify({
        customerName: custUser.name,
        phone: custUser.phone || '+1 555-0102',
        partySize: 1,
      }),
    }, custToken);

    assert(bookRes.status === 201 && bookRes.data.data.status === 'waiting', `Patient booked token ${bookRes.data.data.tokenNumber} (WAITING)`);
    const token = bookRes.data.data;
    customerSocket.emit('join_token', token._id);

    const hospGotCreated = await waitFor(() =>
      hospitalEvents.some((e) => e.ev === 'token:created' && e.payload._id === token._id) &&
      hospitalEvents.some((e) => e.ev === 'queue:updated')
    );
    assert(hospGotCreated, 'Hospital Socket.IO received token:created & queue:updated immediately');

    // Verify hospital isolation (Bank queue does not contain Apollo token)
    const bankTokensRes = await api(`/queues/${(await Queue.findOne({ business: bank._id }))._id}/status`);
    assert(!bankTokensRes.data.data.waitingTokens.some((t) => t._id === token._id), 'Hospital A token never appears in Hospital B queue');

    // Verify department isolation (OPD staff blocked from calling Pediatrics token)
    const crossDeptCall = await api(`/office/tokens/${token._id}/call`, { method: 'POST' }, opdStaffToken);
    assert(crossDeptCall.status === 403, 'OPD staff blocked from Pediatrics token (403)');

    // Verify waiting count incremented
    const dashAfterBook = await api('/office/dashboard', {}, hospAdminToken);
    assert(dashAfterBook.data.data.stats.currentlyWaiting === waitingBefore + 1, 'Hospital waiting count updated in MongoDB');

    // Verify booking confirmation email sent
    const bookedEmailOk = await waitFor(async () =>
      Boolean(await EmailLog.findOne({ token: token._id, notificationType: 'TOKEN_BOOKED', deliveryStatus: 'SENT' }))
    );
    assert(bookedEmailOk, 'Booking confirmation email sent via SMTP');

    // STEP 2: Hospital Staff Calls Specific Patient -> CALLED
    console.log('\nStep 2: Hospital Calls Patient -> CALLED + Email + Socket.IO');
    const callRes = await api(`/office/tokens/${token._id}/call`, {
      method: 'POST',
      body: JSON.stringify({ counterName: 'Counter 3' }),
    }, hospStaffToken);
    assert(callRes.status === 200 && callRes.data.data.status === 'calling', 'Token transitioned to CALLED with assigned counter');
    assert(Boolean(callRes.data.data.calledAt), 'calledAt timestamp recorded');

    // Duplicate call prevention
    const dupCallRes = await api(`/office/tokens/${token._id}/call`, { method: 'POST' }, hospStaffToken);
    assert(dupCallRes.status === 400, 'Duplicate call on already CALLED token rejected (400)');

    const custGotCalled = await waitFor(() =>
      customerEvents.some((e) => e.ev === 'token:called' && e.payload._id === token._id)
    );
    assert(custGotCalled, 'Customer Socket.IO received token:called immediately');

    const calledEmailOk = await waitFor(async () =>
      Boolean(await EmailLog.findOne({ token: token._id, notificationType: 'TOKEN_CALLED', deliveryStatus: 'SENT' }))
    );
    assert(calledEmailOk, 'Token called email sent via SMTP');

    // STEP 3: Start Serving -> SERVING
    console.log('\nStep 3: Start Serving -> SERVING + Socket.IO + Optional Email');
    const serveRes = await api(`/office/tokens/${token._id}/serve`, {
      method: 'POST',
      body: JSON.stringify({ counterName: 'Counter 3' }),
    }, hospStaffToken);
    assert(serveRes.status === 200 && serveRes.data.data.status === 'serving', 'Token transitioned to SERVING');
    assert(Boolean(serveRes.data.data.serviceStartedAt), 'serviceStartedAt timestamp recorded');

    const custGotServing = await waitFor(() =>
      customerEvents.some((e) => e.ev === 'token:serving' && e.payload._id === token._id)
    );
    assert(custGotServing, 'Customer Socket.IO received token:serving immediately');

    const servingEmailOk = await waitFor(async () =>
      Boolean(await EmailLog.findOne({ token: token._id, notificationType: 'TOKEN_SERVING', deliveryStatus: 'SENT' }))
    );
    assert(servingEmailOk, 'Token serving email sent when EMAIL_ON_SERVING=true');

    // STEP 4: Mark as Completed -> COMPLETED
    console.log('\nStep 4: Mark as Completed -> COMPLETED + History + Stats + Email');
    const completedBefore = dashAfterBook.data.data.stats.completedTokens;
    const compRes = await api(`/office/tokens/${token._id}/complete`, {
      method: 'POST',
      body: JSON.stringify({ counterName: 'Counter 3' }),
    }, hospStaffToken);
    assert(compRes.status === 200 && compRes.data.data.status === 'completed', 'Token transitioned to COMPLETED');
    assert(Boolean(compRes.data.data.completedAt), 'completedAt timestamp recorded');

    const custGotCompleted = await waitFor(() =>
      customerEvents.some((e) => e.ev === 'token:completed' && e.payload._id === token._id)
    );
    assert(custGotCompleted, 'Customer Socket.IO received token:completed immediately');

    const compEmailOk = await waitFor(async () =>
      Boolean(await EmailLog.findOne({ token: token._id, notificationType: 'TOKEN_COMPLETED', deliveryStatus: 'SENT' }))
    );
    assert(compEmailOk, 'Token completion email sent via SMTP');

    // Removed from active waiting queue, added to history, stats updated
    const dashAfterComp = await api('/office/dashboard', {}, hospAdminToken);
    assert(dashAfterComp.data.data.stats.completedTokens === completedBefore + 1, 'Hospital completed count incremented in MongoDB');

    const histRes = await api('/office/history?status=COMPLETED', {}, hospAdminToken);
    assert(histRes.data.data.tokens.some((t) => t._id === token._id), 'Completed token appears in History');

    // Cancelled token cannot be called
    const cancelBook = await api(`/queues/${opdQueue._id}/join`, {
      method: 'POST',
      body: JSON.stringify({ customerName: 'Cancelled Patient', phone: '+1 555-9000' }),
    });
    const cancelId = cancelBook.data.data._id;
    await api(`/office/tokens/${cancelId}/cancel`, { method: 'POST' }, hospAdminToken);
    const callCancelled = await api(`/office/tokens/${cancelId}/call`, { method: 'POST' }, hospAdminToken);
    assert(callCancelled.status === 400, 'Cancelled token cannot be called (400)');

    hospitalSocket.disconnect();
    customerSocket.disconnect();
  } finally {
    await new Promise((r) => httpServer.close(r));
    await closeDatabaseConnection();
  }

  console.log(`\n📊 Two-Way Hospital Workflow Results: ${passed} Passed, ${failed} Failed`);
  if (failed > 0) process.exit(1);
  process.exit(0);
}

run().catch((err) => {
  console.error('Two-way test error:', err);
  process.exit(1);
});
