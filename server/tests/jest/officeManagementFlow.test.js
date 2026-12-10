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
  Staff,
  Token,
  ServiceHistory,
  AuditLog,
  EmailLog,
} from '../../models/index.js';
import { setEmailTransportOverride } from '../../services/emailService.js';

describe('End-to-End Database-Driven Office & Hospital Management System', () => {
  const sentEmails = [];
  const ts = Date.now();
  const createdOfficeIds = [];
  const createdUserEmails = [];

  let superAdminUser;
  let superToken = '';
  let otherOffice;

  beforeAll(async () => {
    await connectDB();
    setEmailTransportOverride({
      verify: async () => true,
      sendMail: async (mailOptions) => {
        sentEmails.push(mailOptions);
        return { messageId: `<jest-e2e-${Date.now()}@queueless.test>` };
      },
    });

    const superEmail = `jest_super_${ts}@example.com`;
    createdUserEmails.push(superEmail);
    const hash = await User.hashPassword('SuperPass123');
    superAdminUser = await User.create({
      name: 'Jest Super Admin',
      email: superEmail,
      passwordHash: hash,
      role: 'SUPER_ADMIN',
      accountStatus: 'ACTIVE',
    });

    const loginRes = await request(app)
      .post('/api/auth/office-login')
      .send({ email: superEmail, password: 'SuperPass123' });
    expect(loginRes.status).toBe(200);
    superToken = loginRes.body.data.token;

    otherOffice = await Business.create({
      name: `Other Isolation Office ${ts}`,
      officeCode: `ISO-${String(ts).slice(-5)}`,
      category: 'bank',
      address: '99 Isolation Blvd',
      city: 'Pune',
      status: 'ACTIVE',
      isActive: true,
    });
    createdOfficeIds.push(otherOffice._id);
  });

  afterAll(async () => {
    setEmailTransportOverride(null);
    if (createdOfficeIds.length) {
      await ServiceHistory.deleteMany({ business: { $in: createdOfficeIds } });
      await Token.deleteMany({ business: { $in: createdOfficeIds } });
      await Queue.deleteMany({ business: { $in: createdOfficeIds } });
      await Counter.deleteMany({ office: { $in: createdOfficeIds } });
      await Staff.deleteMany({ office: { $in: createdOfficeIds } });
      await Service.deleteMany({ business: { $in: createdOfficeIds } });
      await AuditLog.deleteMany({ office: { $in: createdOfficeIds } });
      await EmailLog.deleteMany({ office: { $in: createdOfficeIds } });
      await Business.deleteMany({ _id: { $in: createdOfficeIds } });
    }
    if (createdUserEmails.length) {
      await EmailLog.deleteMany({ email: { $in: createdUserEmails } });
      await User.deleteMany({ email: { $in: createdUserEmails } });
    }
    await closeDatabaseConnection();
  });

  it('prevents privileged role assignment during public signup', async () => {
    const custEmail = `jest_pub_${ts}@example.com`;
    createdUserEmails.push(custEmail);
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Public Signup Test',
        email: custEmail,
        password: 'Password123',
        role: 'SUPER_ADMIN',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('CUSTOMER');
  });

  it('executes full Super Admin -> Hospital -> Office Admin -> Dept -> Doctor -> Counter -> Customer Token -> Email flow', async () => {
    const adminEmail = `jest_hospadmin_${ts}@example.com`;
    const doctorEmail = `jest_doctor_${ts}@example.com`;
    const patientEmail = `jest_patientflow_${ts}@example.com`;
    createdUserEmails.push(adminEmail, doctorEmail, patientEmail);

    // 1. Super Admin creates new hospital (with state, pincode, description + invited admin without password)
    const createHospRes = await request(app)
      .post('/api/office/offices')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: `Metro Care Hospital ${ts}`,
        officeCode: `MCH-${String(ts).slice(-5)}`,
        category: 'hospital',
        description: 'Multi-specialty smart hospital',
        address: '42 Health Avenue',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400001',
        contactEmail: `desk_${ts}@metrocare.test`,
        contactPhone: '+91 22 4000 5000',
        operatingHours: '08:00 AM - 08:00 PM',
        numberOfCounters: 2,
        defaultServiceName: 'General Medicine',
        defaultServicePrefix: 'GEN',
        adminName: 'Dr. Admin Deshmukh',
        adminEmail,
        adminPhone: '+91 9800000001',
      });

    expect(createHospRes.status).toBe(201);
    const hospitalId = createHospRes.body.data._id;
    createdOfficeIds.push(hospitalId);
    expect(createHospRes.body.data.state).toBe('Maharashtra');
    expect(createHospRes.body.data.pincode).toBe('400001');

    // Verify ACCOUNT_INVITE email was sent without plain-text password
    const inviteMail = sentEmails.find((m) => m.to === adminEmail);
    expect(inviteMail).toBeTruthy();
    expect(inviteMail.html).toContain(`Metro Care Hospital ${ts}`);
    expect(inviteMail.text).not.toContain('SuperPass123');

    // 2. Super Admin lists Office Admins & resets admin access securely
    const adminsRes = await request(app)
      .get('/api/office/admins')
      .set('Authorization', `Bearer ${superToken}`);
    expect(adminsRes.status).toBe(200);
    const createdAdminRecord = adminsRes.body.data.find((a) => a.email === adminEmail);
    expect(createdAdminRecord).toBeTruthy();

    const resetAccessRes = await request(app)
      .post(`/api/office/admins/${createdAdminRecord._id}/reset-access`)
      .set('Authorization', `Bearer ${superToken}`);
    expect(resetAccessRes.status).toBe(200);
    expect(resetAccessRes.body.resetToken).toBeTruthy();

    // Admin completes password setup using reset token
    const completeSetupRes = await request(app)
      .post('/api/auth/reset-password')
      .send({
        token: resetAccessRes.body.resetToken,
        newPassword: 'AdminStrongPassword123',
      });
    expect(completeSetupRes.status).toBe(200);

    // 3. Hospital Admin logs in & verifies cross-office isolation
    const adminLoginRes = await request(app)
      .post('/api/auth/office-login')
      .send({ email: adminEmail, password: 'AdminStrongPassword123' });
    expect(adminLoginRes.status).toBe(200);
    const adminToken = adminLoginRes.body.data.token;

    const crossOfficeRes = await request(app)
      .get(`/api/office/offices/${otherOffice._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(crossOfficeRes.status).toBe(403);

    // 4. Hospital Admin creates Cardiology department + tests deleting a temp department
    const cardioRes = await request(app)
      .post('/api/office/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Cardiology',
        description: 'Heart & ECG Consultations',
        prefix: 'CRD',
        averageServiceMinutes: 12,
      });
    expect(cardioRes.status).toBe(201);
    const cardioId = cardioRes.body.data.service?._id || cardioRes.body.data._id;

    const tempDeptRes = await request(app)
      .post('/api/office/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Temp Clinic', prefix: 'TMP', averageServiceMinutes: 10 });
    expect(tempDeptRes.status).toBe(201);
    const tempDeptId = tempDeptRes.body.data.service?._id || tempDeptRes.body.data._id;

    const delDeptRes = await request(app)
      .delete(`/api/office/services/${tempDeptId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delDeptRes.status).toBe(200);
    expect(delDeptRes.body.deleted).toBe(true);

    // 5. Hospital Admin creates Doctor, edits without duplicate, and creates Counter assigned to Doctor + Cardiology
    const docRes = await request(app)
      .post('/api/office/staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Dr. Kavita Rao',
        email: doctorEmail,
        phone: '+91 9811112233',
        role: 'DOCTOR',
        isDoctor: true,
        specialization: 'Senior Cardiologist',
        assignedServices: [cardioId],
      });
    expect(docRes.status).toBe(201);
    const doctorStaffId = docRes.body.data._id;

    const updateDocRes = await request(app)
      .patch(`/api/office/staff/${doctorStaffId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ specialization: 'Chief Cardiologist' });
    expect(updateDocRes.status).toBe(200);
    expect(updateDocRes.body.data.specialization).toBe('Chief Cardiologist');

    const counterRes = await request(app)
      .post('/api/office/counters')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Cardiology Desk 3',
        counterNumber: 3,
        assignedStaff: doctorStaffId,
        assignedService: cardioId,
      });
    expect(counterRes.status).toBe(201);

    // 6. Newly created hospital & Cardiology appear dynamically in public Customer Portal API
    const publicRes = await request(app).get('/api/businesses?category=hospital');
    expect(publicRes.status).toBe(200);
    const foundHospital = publicRes.body.data.find((b) => b._id === hospitalId);
    expect(foundHospital).toBeTruthy();
    const cardioDept = foundHospital.departments.find((d) => d.name === 'Cardiology');
    expect(cardioDept).toBeTruthy();
    expect(cardioDept.queueId).toBeTruthy();

    // 7. Customer registers & books token -> appears in hospital queue -> Doctor calls & completes -> email + staff history updated
    const custReg = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Riya Patient', email: patientEmail, password: 'Password123' });
    expect(custReg.status).toBe(201);
    const custToken = custReg.body.data.token;

    const bookRes = await request(app)
      .post(`/api/queues/${cardioDept.queueId}/join`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ customerName: 'Riya Patient', customerEmail: patientEmail, phone: '+91 9998887776' });
    expect(bookRes.status).toBe(201);
    const bookedTokenId = bookRes.body.data._id;

    const hospQueueRes = await request(app)
      .get(`/api/office/queue?status=ALL`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(hospQueueRes.status).toBe(200);
    expect(hospQueueRes.body.data.tokens.some((t) => t._id === bookedTokenId)).toBe(true);

    const callRes = await request(app)
      .post(`/api/office/tokens/${bookedTokenId}/call`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ counterName: 'Cardiology Desk 3' });
    expect(callRes.status).toBe(200);

    const completeRes = await request(app)
      .post(`/api/office/tokens/${bookedTokenId}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ counterName: 'Cardiology Desk 3' });
    expect(completeRes.status).toBe(200);

    const staffHistRes = await request(app)
      .get(`/api/office/staff/${doctorStaffId}/tokens`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(staffHistRes.status).toBe(200);
    expect(staffHistRes.body.data.tokens.some((t) => t._id === bookedTokenId)).toBe(true);

    const superStatsRes = await request(app)
      .get('/api/office/super-stats')
      .set('Authorization', `Bearer ${superToken}`);
    expect(superStatsRes.status).toBe(200);
    expect(superStatsRes.body.data.totalOffices).toBeGreaterThanOrEqual(2);
    expect(superStatsRes.body.data.totalOfficeAdmins).toBeGreaterThanOrEqual(1);
    expect(superStatsRes.body.data.totalTokens).toBeGreaterThanOrEqual(1);
  });
});
