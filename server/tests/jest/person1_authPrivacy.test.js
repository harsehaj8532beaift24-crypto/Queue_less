import request from 'supertest';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import { app } from '../../server.js';
import { connectDB, closeDatabaseConnection } from '../../config/db.js';
import { User, Otp, Token, EmailLog } from '../../models/index.js';
import { setEmailTransportOverride } from '../../services/emailService.js';
import { ensureJestOfficeFixture } from './testFixture.js';

describe('Person 1 — Authentication, Customer Privacy & Email/SMS Notifications (5 Test Cases)', () => {
  const createdEmails = [];
  const createdTokenIds = [];
  const sentEmails = [];
  let fixture = null;

  beforeAll(async () => {
    await connectDB();
    setEmailTransportOverride({
      verify: async () => true,
      sendMail: async (mailOptions) => {
        sentEmails.push(mailOptions);
        return { messageId: `<p1-${Date.now()}@queueless.test>` };
      },
    });
    fixture = await ensureJestOfficeFixture();
  });

  afterAll(async () => {
    setEmailTransportOverride(null);
    if (createdTokenIds.length) {
      await Token.deleteMany({ _id: { $in: createdTokenIds } });
    }
    if (createdEmails.length) {
      await Otp.deleteMany({ email: { $in: createdEmails } });
      await EmailLog.deleteMany({ email: { $in: createdEmails } });
      await User.deleteMany({ email: { $in: createdEmails } });
    }
    await closeDatabaseConnection();
  });

  it('1. Registers a new customer and sends Welcome Email', async () => {
    const email = `p1_reg_${Date.now()}@example.com`;
    createdEmails.push(email);

    const res = await request(app).post('/api/auth/register').send({
      name: 'Person1 User',
      email,
      password: 'Password123',
      phone: '9876543210',
      countryCode: '+91',
    });

    expect(res.status).toBe(201);
    expect(res.body.data.user.email).toBe(email);
    expect(res.body.data.user.phoneNumber).toBe('+919876543210');
    expect(sentEmails.some((m) => m.to === email && /Welcome/i.test(m.subject))).toBe(true);
  });

  it('2. Sends 6-digit Email OTP on login when requireOtp is true and verifies OTP', async () => {
    const email = `p1_otp_${Date.now()}@example.com`;
    createdEmails.push(email);

    await request(app).post('/api/auth/register').send({
      name: 'Person1 OTP',
      email,
      password: 'Password123',
    });

    const loginRes = await request(app).post('/api/auth/login').send({
      email,
      password: 'Password123',
      requireOtp: true,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.otpRequired).toBe(true);

    const otpMail = sentEmails.filter((m) => m.to === email && /Verification Code/i.test(m.subject)).pop();
    const code = otpMail.subject.match(/(\d{6})/)[1];

    const verifyRes = await request(app).post('/api/auth/otp/verify').send({ email, otp: code });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.token).toBeTruthy();
  });

  it('3. Rejects invalid password credentials with 401', async () => {
    const email = `p1_badpw_${Date.now()}@example.com`;
    createdEmails.push(email);

    await request(app).post('/api/auth/register').send({
      name: 'Person1 BadPW',
      email,
      password: 'Password123',
    });

    const res = await request(app).post('/api/auth/login').send({
      email,
      password: 'WrongPassword',
    });
    expect(res.status).toBe(401);
  });

  it('4. Enforces My Tokens privacy and blocks cross-customer access with 403', async () => {
    const ts = Date.now();
    const emailA = `p1_a_${ts}@example.com`;
    const emailB = `p1_b_${ts}@example.com`;
    createdEmails.push(emailA, emailB);

    const regA = await request(app).post('/api/auth/register').send({ name: 'Cust A', email: emailA, password: 'Password123' });
    const regB = await request(app).post('/api/auth/register').send({ name: 'Cust B', email: emailB, password: 'Password123' });

    const bookB = await request(app)
      .post(`/api/queues/${fixture.queue._id}/join`)
      .set('Authorization', `Bearer ${regB.body.data.token}`)
      .send({ customerName: 'Cust B' });
    createdTokenIds.push(bookB.body.data._id);

    const myA = await request(app)
      .get('/api/tokens/my')
      .set('Authorization', `Bearer ${regA.body.data.token}`);
    expect(myA.status).toBe(200);
    expect(myA.body.data.some((t) => t._id === bookB.body.data._id)).toBe(false);

    const crossRead = await request(app)
      .get(`/api/tokens/${bookB.body.data._id}`)
      .set('Authorization', `Bearer ${regA.body.data.token}`);
    expect(crossRead.status).toBe(403);
  });

  it('5. Allows customer to toggle AI Voice Reminder consent in profile', async () => {
    const email = `p1_consent_${Date.now()}@example.com`;
    createdEmails.push(email);

    const reg = await request(app).post('/api/auth/register').send({
      name: 'Consent User',
      email,
      password: 'Password123',
      phone: '9876543215',
    });

    const offRes = await request(app)
      .patch('/api/customer/voice-consent')
      .set('Authorization', `Bearer ${reg.body.data.token}`)
      .send({ voiceReminderConsent: false });
    expect(offRes.status).toBe(200);
    expect(offRes.body.data.user.voiceReminderConsent).toBe(false);
  });
});
