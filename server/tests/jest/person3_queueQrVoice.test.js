import request from 'supertest';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import { app } from '../../server.js';
import { connectDB, closeDatabaseConnection } from '../../config/db.js';
import { User, Token, VoiceCall, EmailLog, ServiceHistory } from '../../models/index.js';
import { setEmailTransportOverride } from '../../services/emailService.js';
import { setTelephonyOverride } from '../../services/telephonyService.js';
import { calculateWaitTimePrediction } from '../../services/predictionService.js';
import { ensureJestOfficeFixture } from './testFixture.js';

describe('Person 3 — QR Generated, Booking Email Sent, Queue Lifecycle, AI Prediction & Voice Call Done (5 Test Cases)', () => {
  const createdEmails = [];
  const createdTokenIds = [];
  const createdVoiceCallIds = [];
  const sentEmails = [];
  let fixture = null;
  let officeToken = '';
  let custToken = '';
  let bookedToken = null;

  beforeAll(async () => {
    await connectDB();
    setEmailTransportOverride({
      verify: async () => true,
      sendMail: async (mailOptions) => {
        sentEmails.push(mailOptions);
        return { messageId: `<p3-${Date.now()}@queueless.test>` };
      },
    });
    setTelephonyOverride({
      initiateCall: async () => ({
        provider: 'twilio',
        providerCallId: `CA${Date.now()}`,
        providerStatus: 'queued',
      }),
      validateWebhook: () => ({ valid: true }),
    });

    fixture = await ensureJestOfficeFixture();
    const ts = Date.now();
    const hash = await User.hashPassword('Password123');
    const staffEmail = `p3_staff_${ts}@example.com`;
    const custEmail = `p3_cust_${ts}@example.com`;
    createdEmails.push(staffEmail, custEmail);

    await User.create({
      name: 'P3 Admin',
      email: staffEmail,
      passwordHash: hash,
      role: 'HOSPITAL_ADMIN',
      assignedOffice: fixture.office._id,
      accountStatus: 'ACTIVE',
    });

    const staffLogin = await request(app)
      .post('/api/auth/office-login')
      .send({ email: staffEmail, password: 'Password123' });
    officeToken = staffLogin.body.data.token;

    const reg = await request(app).post('/api/auth/register').send({
      name: 'P3 Customer',
      email: custEmail,
      password: 'Password123',
      phone: '9876543288',
      countryCode: '+91',
    });
    custToken = reg.body.data.token;
  });

  afterAll(async () => {
    setEmailTransportOverride(null);
    setTelephonyOverride(null);
    if (createdVoiceCallIds.length) {
      await VoiceCall.deleteMany({ _id: { $in: createdVoiceCallIds } });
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

  it('1. QR generated: books token and generates encrypted QR pass URL & hash', async () => {
    const res = await request(app)
      .post(`/api/queues/${fixture.queue._id}/join`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ customerName: 'P3 Customer' });

    expect(res.status).toBe(201);
    bookedToken = res.body.data;
    createdTokenIds.push(bookedToken._id);
    expect(bookedToken.tokenNumber).toBeTruthy();
    expect(bookedToken.qrTokenHash).toHaveLength(32);
    expect(bookedToken.qrCodeData).toContain(bookedToken.tokenNumber);

    const qrRes = await request(app)
      .post('/api/tokens/verify-qr')
      .send({ qrData: bookedToken.qrCodeData });
    expect(qrRes.status).toBe(200);
    expect(qrRes.body.verified).toBe(true);
  });

  it('2. Booking email sent: dispatches booking confirmation email with token details', async () => {
    await new Promise((r) => setTimeout(r, 300));
    const mail = sentEmails.find((m) => m.subject && m.subject.includes(bookedToken.tokenNumber));
    expect(mail).toBeTruthy();
  });

  it('3. Call done: initiates AI voice call and confirms arrival via webhook', async () => {
    await User.updateOne(
      { _id: bookedToken.user },
      { $set: { phoneVerified: true, phoneVerifiedAt: new Date(), voiceReminderConsent: true, voiceReminderConsentAt: new Date() } }
    );
    const callRes = await request(app)
      .post(`/api/office/voice-calls/${bookedToken._id}/initiate`)
      .set('Authorization', `Bearer ${officeToken}`)
      .send({});

    expect(callRes.status).toBe(201);
    const callDoc = callRes.body.data;
    createdVoiceCallIds.push(callDoc._id);

    await request(app)
      .post(`/api/voice/webhook/response?callId=${callDoc.callId}&stage=verify-recipient`)
      .type('form')
      .send({ SpeechResult: 'Yes speaking' });

    const confirmRes = await request(app)
      .post(`/api/voice/webhook/response?callId=${callDoc.callId}&stage=handle-intent`)
      .type('form')
      .send({ SpeechResult: 'Yes I am coming' });
    expect(confirmRes.status).toBe(200);

    const updated = await Token.findById(bookedToken._id).lean();
    expect(updated.arrivalConfirmation).toBe('CONFIRMED');
  });

  it('4. AI Wait-Time Prediction computes estimated minutes cleanly', async () => {
    const pred = await calculateWaitTimePrediction({
      businessId: fixture.office._id,
      serviceId: fixture.service._id,
      peopleAhead: 2,
      activeCounters: 1,
      defaultServiceMinutes: 8,
    });
    expect(pred.estimatedMins).toBeGreaterThanOrEqual(1);
  });

  it('5. Processes live queue token lifecycle (call -> serve -> complete)', async () => {
    const callRes = await request(app)
      .post(`/api/office/tokens/${bookedToken._id}/call`)
      .set('Authorization', `Bearer ${officeToken}`)
      .send({ counterName: 'Counter 1' });
    expect(callRes.status).toBe(200);
    expect(callRes.body.data.status).toBe('calling');

    const serveRes = await request(app)
      .post(`/api/office/tokens/${bookedToken._id}/serve`)
      .set('Authorization', `Bearer ${officeToken}`)
      .send({ counterName: 'Counter 1' });
    expect(serveRes.status).toBe(200);
    expect(serveRes.body.data.status).toBe('serving');

    const completeRes = await request(app)
      .post(`/api/office/tokens/${bookedToken._id}/complete`)
      .set('Authorization', `Bearer ${officeToken}`)
      .send({});
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.status).toBe('completed');
  });
});
