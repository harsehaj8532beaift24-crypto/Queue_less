import request from 'supertest';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import { app } from '../../server.js';
import { connectDB, closeDatabaseConnection } from '../../config/db.js';
import { User, Otp, EmailLog } from '../../models/index.js';
import { setEmailTransportOverride } from '../../services/emailService.js';

describe('Authentication, Welcome Email, Email OTP, Profile & Security', () => {
  const createdEmails = [];
  const sentEmails = [];

  beforeAll(async () => {
    await connectDB();
    setEmailTransportOverride({
      verify: async () => true,
      sendMail: async (mailOptions) => {
        sentEmails.push(mailOptions);
        return { messageId: `<jest-${Date.now()}@queueless.test>` };
      },
    });
  });

  afterAll(async () => {
    setEmailTransportOverride(null);
    if (createdEmails.length) {
      await User.deleteMany({ email: { $in: createdEmails } });
      await Otp.deleteMany({ email: { $in: createdEmails } });
      await EmailLog.deleteMany({ email: { $in: createdEmails } });
    }
    await closeDatabaseConnection();
  });

  it('registers a user, hashes password, and sends a welcome email', async () => {
    const email = `jest_reg_${Date.now()}@example.com`;
    createdEmails.push(email);

    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Jest Registration User',
        email,
        password: 'StrongPassword123',
        phone: '+91 9876543210',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.email).toBe(email);
    expect(res.body.data.user.passwordHash).toBeUndefined();

    const dbUser = await User.findOne({ email }).select('+passwordHash');
    expect(dbUser).toBeTruthy();
    expect(dbUser.passwordHash).not.toBe('StrongPassword123');
    expect(dbUser.passwordHash.startsWith('$2')).toBe(true);

    const welcomeMail = sentEmails.find(
      (m) => m.to === email && /Welcome to QueueLess/i.test(m.subject)
    );
    expect(welcomeMail).toBeTruthy();

    const welcomeLog = await EmailLog.findOne({
      email,
      notificationType: 'WELCOME_EMAIL',
      deliveryStatus: 'SENT',
    });
    expect(welcomeLog).toBeTruthy();
  });

  it('prevents duplicate email registration with 409 status', async () => {
    const email = `jest_dup_${Date.now()}@example.com`;
    createdEmails.push(email);

    await request(app).post('/api/auth/register').send({
      name: 'First Account',
      email,
      password: 'Password123',
    });

    const dupRes = await request(app).post('/api/auth/register').send({
      name: 'Duplicate Account',
      email,
      password: 'Password123',
    });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.success).toBe(false);
  });

  it('logs in with valid credentials, updates profile, changes password, and protects /api/auth/me', async () => {
    const email = `jest_login_${Date.now()}@example.com`;
    createdEmails.push(email);

    await request(app).post('/api/auth/register').send({
      name: 'Login Verify User',
      email,
      password: 'Password123',
    });

    const loginRes = await request(app).post('/api/auth/login').send({
      email,
      password: 'Password123',
    });

    expect(loginRes.status).toBe(200);
    const jwtToken = loginRes.body.data.token;
    expect(jwtToken).toBeTruthy();
    expect(loginRes.headers['x-content-type-options']).toBe('nosniff');
    expect(loginRes.headers['x-frame-options']).toBe('DENY');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${jwtToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe(email);

    const profRes = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({ name: 'Updated Profile Name', phone: '+91 9111122222' });
    expect(profRes.status).toBe(200);
    expect(profRes.body.data.user.name).toBe('Updated Profile Name');

    const pwRes = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({ currentPassword: 'Password123', newPassword: 'NewPassword456' });
    expect(pwRes.status).toBe(200);

    const newLoginRes = await request(app).post('/api/auth/login').send({
      email,
      password: 'NewPassword456',
    });
    expect(newLoginRes.status).toBe(200);

    const unauthRes = await request(app).get('/api/auth/me');
    expect(unauthRes.status).toBe(401);
  });

  it('rejects invalid password credentials with 401 status', async () => {
    const email = `jest_badpw_${Date.now()}@example.com`;
    createdEmails.push(email);

    await request(app).post('/api/auth/register').send({
      name: 'Bad PW User',
      email,
      password: 'CorrectPassword1',
    });

    const badRes = await request(app).post('/api/auth/login').send({
      email,
      password: 'WrongPassword99',
    });

    expect(badRes.status).toBe(401);
    expect(badRes.body.success).toBe(false);
  });

  it('completes Email OTP login flow and prevents OTP reuse', async () => {
    const email = `jest_otp_${Date.now()}@example.com`;
    createdEmails.push(email);

    await request(app).post('/api/auth/register').send({
      name: 'OTP Flow User',
      email,
      password: 'Password123',
    });

    const reqRes = await request(app).post('/api/auth/otp/request').send({ email });
    expect(reqRes.status).toBe(200);
    expect(reqRes.body.success).toBe(true);

    const otpDoc = await Otp.findOne({ email, usedAt: null }).sort({ createdAt: -1 });
    expect(otpDoc).toBeTruthy();
    expect(otpDoc.otpHash).toHaveLength(64);

    const cooldownRes = await request(app).post('/api/auth/otp/request').send({ email });
    expect(cooldownRes.status).toBe(429);

    const otpMail = sentEmails
      .filter((m) => m.to === email && /Verification Code/i.test(m.subject))
      .pop();
    expect(otpMail).toBeTruthy();
    const match = otpMail.subject.match(/(\d{6})/);
    expect(match).toBeTruthy();
    const otpCode = match[1];

    const verifyRes = await request(app)
      .post('/api/auth/otp/verify')
      .send({ email, otp: otpCode });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.token).toBeTruthy();

    const reuseRes = await request(app)
      .post('/api/auth/otp/verify')
      .send({ email, otp: otpCode });
    expect(reuseRes.status).toBe(400);
  });

  it('enforces max OTP verification attempts and rejects expired OTPs', async () => {
    const email = `jest_otplock_${Date.now()}@example.com`;
    createdEmails.push(email);

    await request(app).post('/api/auth/register').send({
      name: 'OTP Lock User',
      email,
      password: 'Password123',
    });

    const reqRes = await request(app).post('/api/auth/otp/request').send({ email });
    expect(reqRes.status).toBe(200);

    for (let i = 0; i < 4; i++) {
      const wrong = await request(app)
        .post('/api/auth/otp/verify')
        .send({ email, otp: '000000' });
      expect([400, 429]).toContain(wrong.status);
    }

    const fifth = await request(app)
      .post('/api/auth/otp/verify')
      .send({ email, otp: '000000' });
    expect(fifth.status).toBe(429);

    const expiredCode = '654321';
    await Otp.create({
      email,
      purpose: 'LOGIN',
      otpHash: Otp.hashCode(expiredCode),
      expiresAt: new Date(Date.now() - 60000),
      attempts: 0,
      maxAttempts: 5,
    });
    const expRes = await request(app)
      .post('/api/auth/otp/verify')
      .send({ email, otp: expiredCode });
    expect(expRes.status).toBe(400);
  });

  it('hides /api/auth/demo-accounts when NODE_ENV=production', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const res = await request(app).get('/api/auth/demo-accounts');
      expect(res.status).toBe(404);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('rejects OTP email requests with 503 when SMTP is unconfigured in production', async () => {
    const email = `jest_prod_otp_${Date.now()}@example.com`;
    createdEmails.push(email);
    await request(app).post('/api/auth/register').send({
      name: 'Prod OTP Check',
      email,
      password: 'Password123',
    });

    const prevEnv = process.env.NODE_ENV;
    const prevUser = process.env.SMTP_USER;
    process.env.NODE_ENV = 'production';
    process.env.SMTP_USER = '';
    setEmailTransportOverride(null);
    try {
      const res = await request(app).post('/api/auth/otp/request').send({ email });
      expect(res.status).toBe(503);
      expect(res.body.success).toBe(false);
    } finally {
      process.env.NODE_ENV = prevEnv;
      process.env.SMTP_USER = prevUser;
      setEmailTransportOverride({
        verify: async () => true,
        sendMail: async (mailOptions) => {
          sentEmails.push(mailOptions);
          return { messageId: `<jest-${Date.now()}@queueless.test>` };
        },
      });
    }
  });

  it('sends verification Email OTP during both signup and login when requireOtp is true', async () => {
    const email = `jest_2fa_otp_${Date.now()}@example.com`;
    createdEmails.push(email);

    // 1. Signup with requireOtp: true sends OTP and withholds JWT until OTP verify
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Two Step OTP User',
      email,
      password: 'Password123',
      phone: '9876543299',
      countryCode: '+91',
      requireOtp: true,
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.otpRequired).toBe(true);
    expect(regRes.body.data.token).toBeUndefined();

    const signupOtpMail = sentEmails
      .filter((m) => m.to === email && /Verification Code/i.test(m.subject))
      .pop();
    expect(signupOtpMail).toBeTruthy();
    const signupOtp = signupOtpMail.subject.match(/(\d{6})/)[1];

    const verifySignupRes = await request(app)
      .post('/api/auth/otp/verify')
      .send({ email, otp: signupOtp });
    expect(verifySignupRes.status).toBe(200);
    expect(verifySignupRes.body.data.token).toBeTruthy();

    // Clear cooldown on last OTP so immediate login OTP works
    await Otp.updateMany({ email }, { $set: { lastSentAt: new Date(Date.now() - 60000), createdAt: new Date(Date.now() - 60000) } });

    // 2. Password Login with requireOtp: true sends fresh OTP and requires verification
    const loginRes = await request(app).post('/api/auth/login').send({
      email,
      password: 'Password123',
      requireOtp: true,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.otpRequired).toBe(true);
    expect(loginRes.body.data.token).toBeUndefined();

    const loginOtpMail = sentEmails
      .filter((m) => m.to === email && /Verification Code/i.test(m.subject))
      .pop();
    expect(loginOtpMail).toBeTruthy();
    const loginOtp = loginOtpMail.subject.match(/(\d{6})/)[1];

    const verifyLoginRes = await request(app)
      .post('/api/auth/otp/verify')
      .send({ email, otp: loginOtp });
    expect(verifyLoginRes.status).toBe(200);
    expect(verifyLoginRes.body.data.token).toBeTruthy();
  });
});
