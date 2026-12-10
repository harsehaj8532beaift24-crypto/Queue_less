import request from 'supertest';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import { app } from '../../server.js';
import { connectDB, closeDatabaseConnection } from '../../config/db.js';
import { User, AuditLog } from '../../models/index.js';
import { setEmailTransportOverride } from '../../services/emailService.js';
import { ensureJestOfficeFixture } from './testFixture.js';

describe('Admin Manage Users API & RBAC Security', () => {
  const createdEmails = [];
  let adminToken = '';
  let staffToken = '';
  let customerToken = '';
  let officeId = null;

  beforeAll(async () => {
    await connectDB();
    setEmailTransportOverride({
      verify: async () => true,
      sendMail: async () => ({ messageId: `<jest-admin-${Date.now()}@queueless.test>` }),
    });

    const fixture = await ensureJestOfficeFixture();
    officeId = fixture.office._id;

    const ts = Date.now();
    const adminEmail = `jest_admin_${ts}@example.com`;
    const staffEmail = `jest_staff_${ts}@example.com`;
    const custEmail = `jest_cust_${ts}@example.com`;
    createdEmails.push(adminEmail, staffEmail, custEmail);

    const passwordHash = await User.hashPassword('Password123');
    await User.create([
      {
        name: 'Jest Office Admin',
        email: adminEmail,
        passwordHash,
        role: 'OFFICE_ADMIN',
        assignedOffice: officeId,
        accountStatus: 'ACTIVE',
      },
      {
        name: 'Jest Office Staff',
        email: staffEmail,
        passwordHash,
        role: 'OFFICE_STAFF',
        assignedOffice: officeId,
        accountStatus: 'ACTIVE',
      },
      {
        name: 'Jest Customer',
        email: custEmail,
        passwordHash,
        role: 'CUSTOMER',
        accountStatus: 'ACTIVE',
      },
    ]);

    const [aRes, sRes, cRes] = await Promise.all([
      request(app).post('/api/auth/office-login').send({ email: adminEmail, password: 'Password123' }),
      request(app).post('/api/auth/office-login').send({ email: staffEmail, password: 'Password123' }),
      request(app).post('/api/auth/login').send({ email: custEmail, password: 'Password123' }),
    ]);

    adminToken = aRes.body.data.token;
    staffToken = sRes.body.data.token;
    customerToken = cRes.body.data.token;
  });

  afterAll(async () => {
    setEmailTransportOverride(null);
    if (createdEmails.length) {
      await AuditLog.deleteMany({ summary: { $regex: /jest_/i } });
      await User.deleteMany({ email: { $in: createdEmails } });
    }
    await closeDatabaseConnection();
  });

  it('rejects unauthorized access (unauthenticated, customer, and staff)', async () => {
    const unauth = await request(app).get('/api/office/users');
    expect(unauth.status).toBe(401);

    const custForbidden = await request(app)
      .get('/api/office/users')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(custForbidden.status).toBe(403);

    const staffForbidden = await request(app)
      .get('/api/office/users')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffForbidden.status).toBe(403);
  });

  it('supports full admin CRUD lifecycle, status deactivation, token history, and delete', async () => {
    const managedEmail = `jest_managed_${Date.now()}@example.com`;
    createdEmails.push(managedEmail);

    // 1. Create
    const createRes = await request(app)
      .post('/api/office/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Managed User Alpha',
        email: managedEmail,
        password: 'UserPass123',
        phone: '+91 9000011111',
        role: 'CUSTOMER',
      });

    expect(createRes.status).toBe(201);
    const createdId = createRes.body.data._id;
    expect(createRes.body.data.passwordHash).toBeUndefined();

    // 2. List & Search (verify no passwordHash leakage)
    const listRes = await request(app)
      .get(`/api/office/users?search=${encodeURIComponent(managedEmail)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.length).toBe(1);
    expect(listRes.body.data[0].passwordHash).toBeUndefined();

    // 3. Edit User
    const updateRes = await request(app)
      .patch(`/api/office/users/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Managed User Beta', phone: '+91 9000022222' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.name).toBe('Managed User Beta');

    // 4. Deactivate Status -> Login must fail with 403
    const statusRes = await request(app)
      .patch(`/api/office/users/${createdId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ accountStatus: 'INACTIVE' });
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.accountStatus).toBe('INACTIVE');

    const blockedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: managedEmail, password: 'UserPass123' });
    expect(blockedLogin.status).toBe(403);

    // 5. Token History
    const histRes = await request(app)
      .get(`/api/office/users/${createdId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(histRes.status).toBe(200);
    expect(Array.isArray(histRes.body.data.tokens)).toBe(true);

    // 6. Delete User
    const delRes = await request(app)
      .delete(`/api/office/users/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);

    const checkDeleted = await User.findById(createdId);
    expect(checkDeleted).toBeNull();
  });
});
