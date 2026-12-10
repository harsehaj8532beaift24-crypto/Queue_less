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
  Business,
  Service,
  Queue,
  Counter,
  Token,
  ServiceHistory,
  EmailLog,
  AuditLog,
} from '../../models/index.js';
import { setEmailTransportOverride } from '../../services/emailService.js';

describe('Customer Privacy, Office Isolation, Standard Removal & Real-Time E2E', () => {
  const createdUserEmails = [];
  const createdOfficeIds = [];
  const createdTokenIds = [];
  const sentEmails = [];

  let superToken = '';
  let neelamOfficeId = '';
  let neelamServiceId = '';
  let neelamQueueId = '';
  let neelamAdminToken = '';
  let otherOfficeId = '';
  let otherQueueId = '';
  let otherAdminToken = '';

  let custAToken = '';
  let custAId = '';
  let custBToken = '';
  let custBId = '';

  beforeAll(async () => {
    await connectDB();
    setEmailTransportOverride({
      verify: async () => true,
      sendMail: async (mailOptions) => {
        sentEmails.push(mailOptions);
        return { messageId: `<jest-privacy-${Date.now()}@queueless.test>` };
      },
    });

    const ts = Date.now();
    const hash = await User.hashPassword('Password123');

    const superEmail = `jest_priv_super_${ts}@example.com`;
    createdUserEmails.push(superEmail);
    await User.create({
      name: 'Jest Super Admin',
      email: superEmail,
      passwordHash: hash,
      role: 'SUPER_ADMIN',
      accountStatus: 'ACTIVE',
    });
    const superLogin = await request(app)
      .post('/api/auth/office-login')
      .send({ email: superEmail, password: 'Password123' });
    superToken = superLogin.body.data.token;

    // 1. Create Neelam Hospital via Super Admin Office Management
    const neelamAdminEmail = `jest_neelam_admin_${ts}@example.com`;
    createdUserEmails.push(neelamAdminEmail);
    const neelamRes = await request(app)
      .post('/api/office/offices')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: `Neelam Hospital Jest ${ts}`,
        officeCode: `NLM-JEST-${ts}`,
        category: 'hospital',
        address: 'NH-64, Rajpura',
        city: 'Rajpura',
        state: 'Punjab',
        pincode: '140401',
        contactPhone: '+91 9876500001',
        contactEmail: 'desk@neelam.local',
        numberOfCounters: 2,
        operatingHours: '08:00 AM - 08:00 PM',
        adminName: 'Dr. Neelam Admin',
        adminEmail: neelamAdminEmail,
        adminPassword: 'Password123',
      });
    expect(neelamRes.status).toBe(201);
    neelamOfficeId = neelamRes.body.data._id;
    createdOfficeIds.push(neelamOfficeId);

    const nLogin = await request(app)
      .post('/api/auth/office-login')
      .send({ email: neelamAdminEmail, password: 'Password123' });
    neelamAdminToken = nLogin.body.data.token;

    const svcRes = await request(app)
      .post('/api/office/services')
      .set('Authorization', `Bearer ${neelamAdminToken}`)
      .send({
        name: 'Cardiology OPD',
        prefix: 'CRD',
        averageServiceMinutes: 12,
      });
    expect(svcRes.status).toBe(201);
    neelamServiceId = svcRes.body.data.service._id;
    neelamQueueId = svcRes.body.data.queue._id;

    // 2. Create Second Isolated Hospital
    const otherAdminEmail = `jest_other_admin_${ts}@example.com`;
    createdUserEmails.push(otherAdminEmail);
    const otherRes = await request(app)
      .post('/api/office/offices')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: `Other Hospital Jest ${ts}`,
        officeCode: `OTH-JEST-${ts}`,
        category: 'hospital',
        address: '200 Other Rd',
        city: 'Chandigarh',
        adminName: 'Other Admin',
        adminEmail: otherAdminEmail,
        adminPassword: 'Password123',
      });
    otherOfficeId = otherRes.body.data._id;
    createdOfficeIds.push(otherOfficeId);

    const oLogin = await request(app)
      .post('/api/auth/office-login')
      .send({ email: otherAdminEmail, password: 'Password123' });
    otherAdminToken = oLogin.body.data.token;

    const oSvc = await request(app)
      .post('/api/office/services')
      .set('Authorization', `Bearer ${otherAdminToken}`)
      .send({ name: 'Dental', prefix: 'DNT', averageServiceMinutes: 10 });
    otherQueueId = oSvc.body.data.queue._id;

    // 3. Register Customer A and Customer B
    const emailA = `jest_custa_${ts}@example.com`;
    const emailB = `jest_custb_${ts}@example.com`;
    createdUserEmails.push(emailA, emailB);

    const regA = await request(app).post('/api/auth/register').send({
      name: 'Customer A',
      email: emailA,
      password: 'Password123',
      phone: '9876543210',
    });
    custAToken = regA.body.data.token;
    custAId = regA.body.data.user._id;

    const regB = await request(app).post('/api/auth/register').send({
      name: 'Customer B',
      email: emailB,
      password: 'Password123',
      phone: '9876543211',
    });
    custBToken = regB.body.data.token;
    custBId = regB.body.data.user._id;
  });

  afterAll(async () => {
    setEmailTransportOverride(null);
    if (createdTokenIds.length) {
      await ServiceHistory.deleteMany({ token: { $in: createdTokenIds } });
      await EmailLog.deleteMany({ token: { $in: createdTokenIds } });
      await Token.deleteMany({ _id: { $in: createdTokenIds } });
    }
    if (createdOfficeIds.length) {
      await Counter.deleteMany({ office: { $in: createdOfficeIds } });
      await Queue.deleteMany({ business: { $in: createdOfficeIds } });
      await Service.deleteMany({ business: { $in: createdOfficeIds } });
      await AuditLog.deleteMany({ office: { $in: createdOfficeIds } });
      await Business.deleteMany({ _id: { $in: createdOfficeIds } });
    }
    if (createdUserEmails.length) {
      await EmailLog.deleteMany({ email: { $in: createdUserEmails } });
      await User.deleteMany({ email: { $in: createdUserEmails } });
    }
    await closeDatabaseConnection();
  });

  it('rejects Standard booking option and mismatched office/service combinations', async () => {
    const stdRes = await request(app)
      .post(`/api/queues/${neelamQueueId}/join`)
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        customerName: 'Customer A',
        tokenType: 'Standard',
      });
    expect(stdRes.status).toBe(400);
    expect(stdRes.body.message).toMatch(/Standard is not a valid booking option/i);

    const mismatchRes = await request(app)
      .post(`/api/queues/${otherQueueId}/join`)
      .set('Authorization', `Bearer ${custAToken}`)
      .send({
        customerName: 'Customer A',
        officeId: neelamOfficeId,
      });
    expect(mismatchRes.status).toBe(400);
  });

  it('enforces strict customer privacy, office isolation, booking email, QR pass, and status sync', async () => {
    // Customer A books at Neelam Hospital
    const bookARes = await request(app)
      .post(`/api/queues/${neelamQueueId}/join`)
      .set('Authorization', `Bearer ${custAToken}`)
      .send({ customerName: 'Customer A', officeId: neelamOfficeId });
    expect(bookARes.status).toBe(201);
    const tokenA = bookARes.body.data;
    createdTokenIds.push(tokenA._id);
    expect(String(tokenA.business._id || tokenA.business)).toBe(neelamOfficeId);
    expect(String(tokenA.service._id || tokenA.service)).toBe(neelamServiceId);
    expect(String(tokenA.user)).toBe(custAId);
    expect(tokenA.qrCodeData).toContain(tokenA.tokenNumber);

    // Customer B books at Other Hospital
    const bookBRes = await request(app)
      .post(`/api/queues/${otherQueueId}/join`)
      .set('Authorization', `Bearer ${custBToken}`)
      .send({ customerName: 'Customer B', officeId: otherOfficeId });
    expect(bookBRes.status).toBe(201);
    const tokenB = bookBRes.body.data;
    createdTokenIds.push(tokenB._id);
    expect(String(tokenB.user)).toBe(custBId);

    // Customer Privacy: A sees only A; B sees only B; A cannot pass ?phone or ?tokenIds or access B by ID
    const myARes = await request(app)
      .get(`/api/tokens/my?phone=9876543211&tokenIds=${tokenB._id}`)
      .set('Authorization', `Bearer ${custAToken}`);
    expect(myARes.status).toBe(200);
    expect(myARes.body.data.every((t) => t._id === tokenA._id)).toBe(true);

    const myBRes = await request(app)
      .get('/api/tokens/my')
      .set('Authorization', `Bearer ${custBToken}`);
    expect(myBRes.status).toBe(200);
    expect(myBRes.body.data.every((t) => t._id === tokenB._id)).toBe(true);

    const crossCustRead = await request(app)
      .get(`/api/tokens/${tokenB._id}`)
      .set('Authorization', `Bearer ${custAToken}`);
    expect(crossCustRead.status).toBe(403);

    const crossCustCancel = await request(app)
      .patch(`/api/tokens/${tokenB._id}/cancel`)
      .set('Authorization', `Bearer ${custAToken}`);
    expect(crossCustCancel.status).toBe(403);

    // Office Isolation: Neelam Admin sees Token A, NOT Token B, and cannot query Other Hospital
    const neelamQueueRes = await request(app)
      .get('/api/office/queue?status=ALL')
      .set('Authorization', `Bearer ${neelamAdminToken}`);
    expect(neelamQueueRes.status).toBe(200);
    const neelamTokens = neelamQueueRes.body.data.tokens;
    expect(neelamTokens.some((t) => t._id === tokenA._id)).toBe(true);
    expect(neelamTokens.some((t) => t._id === tokenB._id)).toBe(false);

    const crossOfficeTokens = await request(app)
      .get(`/api/tokens/business/${otherOfficeId}`)
      .set('Authorization', `Bearer ${neelamAdminToken}`);
    expect(crossOfficeTokens.status).toBe(403);

    // Real-Time Lifecycle: Neelam calls & completes Token A -> Customer A sees updated status
    const callRes = await request(app)
      .post(`/api/office/tokens/${tokenA._id}/call`)
      .set('Authorization', `Bearer ${neelamAdminToken}`)
      .send({ counterName: 'Counter 1' });
    expect(callRes.status).toBe(200);
    expect(callRes.body.data.status).toBe('calling');

    const completeRes = await request(app)
      .post(`/api/office/tokens/${tokenA._id}/complete`)
      .set('Authorization', `Bearer ${neelamAdminToken}`)
      .send({});
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.status).toBe('completed');

    const afterMyA = await request(app)
      .get('/api/tokens/my')
      .set('Authorization', `Bearer ${custAToken}`);
    expect(afterMyA.status).toBe(200);
    expect(afterMyA.body.data[0].status).toBe('completed');

    // Booking Confirmation Email verified
    await new Promise((r) => setTimeout(r, 300));
    const bookingEmail = sentEmails.find((m) => m.subject && m.subject.includes(tokenA.tokenNumber));
    expect(bookingEmail).toBeTruthy();
  });
});
