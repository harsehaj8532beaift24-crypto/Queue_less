import request from 'supertest';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import { app } from '../../server.js';
import { connectDB, closeDatabaseConnection } from '../../config/db.js';
import {
  User,
  Token,
  ServiceHistory,
  EmailLog,
} from '../../models/index.js';
import { setEmailTransportOverride } from '../../services/emailService.js';
import { calculateWaitTimePrediction, getQueueIntelligence } from '../../services/predictionService.js';
import { ensureJestOfficeFixture } from './testFixture.js';

describe('Token Booking, Hospital Queue Sync, Emails & AI Queue Intelligence', () => {
  const createdTokenIds = [];
  const createdHistoryIds = [];
  const createdEmails = [];
  const sentEmails = [];
  let officeToken = '';
  let fixture = null;
  let customerUser = null;

  beforeAll(async () => {
    await connectDB();
    setEmailTransportOverride({
      verify: async () => true,
      sendMail: async (mailOptions) => {
        sentEmails.push(mailOptions);
        return { messageId: `<jest-queue-${Date.now()}@queueless.test>` };
      },
    });

    fixture = await ensureJestOfficeFixture();
    const officeId = fixture.office._id;

    const ts = Date.now();
    const staffEmail = `jest_hosp_${ts}@example.com`;
    const custEmail = `jest_patient_${ts}@example.com`;
    createdEmails.push(staffEmail, custEmail);

    const passwordHash = await User.hashPassword('Password123');
    await User.create({
      name: 'Jest Hospital Admin',
      email: staffEmail,
      passwordHash,
      role: 'HOSPITAL_ADMIN',
      assignedOffice: officeId,
      accountStatus: 'ACTIVE',
    });
    customerUser = await User.create({
      name: 'Jest Patient',
      email: custEmail,
      passwordHash,
      role: 'CUSTOMER',
      accountStatus: 'ACTIVE',
    });

    const loginRes = await request(app)
      .post('/api/auth/office-login')
      .send({ email: staffEmail, password: 'Password123' });
    officeToken = loginRes.body.data.token;
  });

  afterAll(async () => {
    setEmailTransportOverride(null);
    if (createdHistoryIds.length) {
      await ServiceHistory.deleteMany({ _id: { $in: createdHistoryIds } });
    }
    if (createdTokenIds.length) {
      await ServiceHistory.deleteMany({ token: { $in: createdTokenIds } });
      await EmailLog.deleteMany({ token: { $in: createdTokenIds } });
      await Token.deleteMany({ _id: { $in: createdTokenIds } });
    }
    if (createdEmails.length) {
      await EmailLog.deleteMany({ email: { $in: createdEmails } });
      await User.deleteMany({ email: { $in: createdEmails } });
    }
    await closeDatabaseConnection();
  });

  it('books token, verifies booking email fields, processes lifecycle, and logs notifications', async () => {
    const officeId = fixture.office._id;
    const queueId = fixture.queue._id;

    // 1. Customer books token
    const bookRes = await request(app)
      .post(`/api/queues/${queueId}/join`)
      .send({
        customerName: 'Jest Patient Booking',
        customerEmail: customerUser.email,
        phone: '+91 9123456789',
        partySize: 1,
      });

    expect(bookRes.status).toBe(201);
    const tokenDoc = bookRes.body.data;
    createdTokenIds.push(tokenDoc._id);
    expect(tokenDoc.tokenNumber).toBeTruthy();
    expect(tokenDoc.predictionMeta).toBeDefined();
    expect(tokenDoc.predictionMeta.expectedServiceStartTime).toBeTruthy();

    // 2. Appears in Hospital/Office Live Queue
    const queueRes = await request(app)
      .get(`/api/office/queue?officeId=${officeId}&status=ALL`)
      .set('Authorization', `Bearer ${officeToken}`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.tokens.some((t) => t._id === tokenDoc._id)).toBe(true);

    // 3. Call Specific Token -> Serve -> Complete
    const callRes = await request(app)
      .post(`/api/office/tokens/${tokenDoc._id}/call`)
      .set('Authorization', `Bearer ${officeToken}`)
      .send({ counterName: 'Counter 1' });
    expect(callRes.status).toBe(200);
    expect(callRes.body.data.status).toBe('calling');

    const serveRes = await request(app)
      .post(`/api/office/tokens/${tokenDoc._id}/serve`)
      .set('Authorization', `Bearer ${officeToken}`)
      .send({ counterName: 'Counter 1' });
    expect(serveRes.status).toBe(200);
    expect(serveRes.body.data.status).toBe('serving');

    const completeRes = await request(app)
      .post(`/api/office/tokens/${tokenDoc._id}/complete`)
      .set('Authorization', `Bearer ${officeToken}`)
      .send({});
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.status).toBe('completed');

    await new Promise((r) => setTimeout(r, 400));
    const logs = await EmailLog.find({ token: tokenDoc._id }).lean();
    const types = logs.map((l) => l.notificationType);
    expect(types).toContain('TOKEN_BOOKED');
    expect(types).toContain('TOKEN_CALLED');
    expect(types).toContain('TOKEN_COMPLETED');

    const bookedMail = sentEmails.find(
      (m) => m.to === customerUser.email && m.subject.includes(tokenDoc.tokenNumber)
    );
    expect(bookedMail).toBeTruthy();
    expect(bookedMail.text).toContain('+91 9123456789');
    expect(bookedMail.text).toContain('Queue Position');
    expect(Array.isArray(bookedMail.attachments)).toBe(true);
    expect(bookedMail.attachments.some((att) => att.cid === 'queueless-qr')).toBe(true);
    expect(bookedMail.html).toContain('cid:queueless-qr');
    expect(bookedMail.html).toContain('Encrypted Check-in QR');
    expect(bookedMail.html).toContain('People Ahead');
    expect(bookedMail.html).toContain('Assigned Counter');
    expect(bookedMail.html).toContain('Doctor / Staff');
  });

  it('trains Ridge Regression with chronological 75/25 MAE/RMSE, optimization, peak forecast, and anomaly detection', async () => {
    const officeId = fixture.office._id;
    const serviceId = fixture.service._id;
    const queueId = fixture.queue._id;

    // Clear prior ServiceHistory for clean isolated insufficient-data verification
    await ServiceHistory.deleteMany({ business: officeId, service: serviceId });

    const coldStartPred = await calculateWaitTimePrediction({
      businessId: officeId,
      serviceId,
      peopleAhead: 2,
      activeCounters: 1,
      defaultServiceMinutes: 8,
    });
    expect(coldStartPred.isDataDriven).toBe(false);
    expect(coldStartPred.evaluation.status).toBe('INSUFFICIENT_HISTORICAL_DATA');
    expect(coldStartPred.evaluation.maeMins).toBeNull();

    // Seed 16 chronological historical completions inside isolated test DB
    const dummyToken = await Token.create({
      tokenNumber: `QL-HIST-${Date.now()}`,
      sequenceNumber: 999,
      queue: queueId,
      business: officeId,
      service: serviceId,
      customerName: 'History Seed Ref',
      qrCodeData: 'https://test.local/token',
      qrTokenHash: `hist_${Date.now()}`,
      status: 'completed',
    });
    createdTokenIds.push(dummyToken._id);

    const historyDocs = [];
    for (let i = 0; i < 16; i++) {
      const hour = 9 + (i % 6);
      const dur = 7 + (i % 4);
      historyDocs.push({
        token: dummyToken._id,
        business: officeId,
        service: serviceId,
        queue: queueId,
        tokenNumber: `QL-H-${i}`,
        waitDurationMins: dur * 2,
        serviceDurationMins: dur,
        date: new Date(Date.now() - (16 - i) * 3600000),
        hourOfDay: hour,
        dayOfWeek: (1 + i) % 5,
        status: 'completed',
      });
    }
    const insertedHist = await ServiceHistory.insertMany(historyDocs);
    insertedHist.forEach((h) => createdHistoryIds.push(h._id));

    const trainedPred = await calculateWaitTimePrediction({
      businessId: officeId,
      serviceId,
      peopleAhead: 3,
      activeCounters: 1,
      defaultServiceMinutes: 8,
    });
    expect(trainedPred.isDataDriven).toBe(true);
    expect(trainedPred.evaluation.status).toBe('EVALUATED');
    expect(typeof trainedPred.evaluation.maeMins).toBe('number');
    expect(typeof trainedPred.evaluation.rmseMins).toBe('number');
    expect(trainedPred.predictedQueueDelayMins).toBeGreaterThanOrEqual(0);

    const intelRes = await request(app)
      .get('/api/office/ai-intelligence')
      .set('Authorization', `Bearer ${officeToken}`);
    expect(intelRes.status).toBe(200);
    expect(intelRes.body.data.predictionModel.overallMaeMins).toBeGreaterThanOrEqual(0);
    expect(intelRes.body.data.optimization).toBeDefined();
    expect(intelRes.body.data.peakForecast.hasSufficientData).toBe(true);
    expect(intelRes.body.data.anomalies.detectionMethod).toMatch(/Z-Score/i);

    const directIntel = await getQueueIntelligence(officeId);
    expect(directIntel.predictionModel.evaluatedServicesCount).toBe(1);
  });
});
