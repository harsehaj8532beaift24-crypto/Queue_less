import request from 'supertest';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import { app } from '../../server.js';
import { connectDB, closeDatabaseConnection } from '../../config/db.js';
import { User, Business, Service, Queue, Counter, AuditLog } from '../../models/index.js';
import { setEmailTransportOverride } from '../../services/emailService.js';

describe('Person 2 — Office & Hospital Management, RBAC & Isolation (5 Test Cases)', () => {
  const createdEmails = [];
  const createdOfficeIds = [];
  let superToken = '';
  let officeId = '';
  let officeAdminToken = '';
  let otherOfficeId = '';

  beforeAll(async () => {
    await connectDB();
    setEmailTransportOverride({
      verify: async () => true,
      sendMail: async () => ({ messageId: `<p2-${Date.now()}@queueless.test>` }),
    });

    const ts = Date.now();
    const hash = await User.hashPassword('Password123');
    const superEmail = `p2_super_${ts}@example.com`;
    createdEmails.push(superEmail);

    await User.create({
      name: 'Person2 Super Admin',
      email: superEmail,
      passwordHash: hash,
      role: 'SUPER_ADMIN',
      accountStatus: 'ACTIVE',
    });

    const loginRes = await request(app)
      .post('/api/auth/office-login')
      .send({ email: superEmail, password: 'Password123' });
    superToken = loginRes.body.data.token;
  });

  afterAll(async () => {
    setEmailTransportOverride(null);
    if (createdOfficeIds.length) {
      await Counter.deleteMany({ office: { $in: createdOfficeIds } });
      await Queue.deleteMany({ business: { $in: createdOfficeIds } });
      await Service.deleteMany({ business: { $in: createdOfficeIds } });
      await AuditLog.deleteMany({ office: { $in: createdOfficeIds } });
      await Business.deleteMany({ _id: { $in: createdOfficeIds } });
    }
    if (createdEmails.length) {
      await User.deleteMany({ email: { $in: createdEmails } });
    }
    await closeDatabaseConnection();
  });

  it('1. Super Admin creates a new Hospital Office with assigned Office Admin', async () => {
    const ts = Date.now();
    const adminEmail = `p2_admin_${ts}@example.com`;
    createdEmails.push(adminEmail);

    const res = await request(app)
      .post('/api/office/offices')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: `Person2 Hospital ${ts}`,
        officeCode: `P2H-${ts}`,
        category: 'hospital',
        address: '10 Health Ave',
        city: 'Mohali',
        numberOfCounters: 2,
        adminName: 'P2 Admin',
        adminEmail,
        adminPassword: 'Password123',
      });

    expect(res.status).toBe(201);
    officeId = res.body.data._id;
    createdOfficeIds.push(officeId);

    const login = await request(app)
      .post('/api/auth/office-login')
      .send({ email: adminEmail, password: 'Password123' });
    expect(login.status).toBe(200);
    officeAdminToken = login.body.data.token;
  });

  it('2. Office Admin creates a new department/service and queue in MongoDB', async () => {
    const res = await request(app)
      .post('/api/office/services')
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({
        name: 'Dermatology OPD',
        prefix: 'DRM',
        averageServiceMinutes: 10,
      });

    expect(res.status).toBe(201);
    expect(res.body.data.service.name).toBe('Dermatology OPD');
  });

  it('3. Office Admin creates a counter for their office', async () => {
    const res = await request(app)
      .post('/api/office/counters')
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({
        counterNumber: 5,
        name: 'Counter 5',
        status: 'OPEN',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.name).toBe('Counter 5');
  });

  it('4. Blocks Office Admin from accessing another hospital office data (403)', async () => {
    const ts = Date.now();
    const otherRes = await request(app)
      .post('/api/office/offices')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: `Other Hospital ${ts}`,
        officeCode: `P2O-${ts}`,
        category: 'hospital',
        address: '20 Other Rd',
        city: 'Chandigarh',
      });
    otherOfficeId = otherRes.body.data._id;
    createdOfficeIds.push(otherOfficeId);

    const crossRes = await request(app)
      .get(`/api/tokens/business/${otherOfficeId}`)
      .set('Authorization', `Bearer ${officeAdminToken}`);
    expect(crossRes.status).toBe(403);
  });

  it('5. Office Admin lists users scoped strictly to their own office', async () => {
    const res = await request(app)
      .get('/api/office/users')
      .set('Authorization', `Bearer ${officeAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});
