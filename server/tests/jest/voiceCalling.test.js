import request from 'supertest';
import twilio from 'twilio';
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
  Otp,
  Token,
  VoiceCall,
  Notification,
  ServiceHistory,
  EmailLog,
  AuditLog,
} from '../../models/index.js';
import { setEmailTransportOverride } from '../../services/emailService.js';
import { setSmsTransportOverride } from '../../services/phoneVerificationService.js';
import { setTelephonyOverride } from '../../services/telephonyService.js';
import { ensureJestOfficeFixture } from './testFixture.js';

describe('AI-Powered Customer Voice Calling System', () => {
  const createdEmails = [];
  const createdUserIds = [];
  const createdTokenIds = [];
  const createdVoiceCallIds = [];
  const sentSmsMessages = [];
  const initiatedProviderCalls = [];

  let fixture = null;
  let otherOffice = null;
  let otherOfficeAdminToken = '';
  let officeAdminToken = '';

  const origTwilioEnv = {
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_PHONE_NUMBER: process.env.TWILIO_PHONE_NUMBER,
    TWILIO_WEBHOOK_BASE_URL: process.env.TWILIO_WEBHOOK_BASE_URL,
    SMS_PROVIDER: process.env.SMS_PROVIDER,
    SMS_API_KEY: process.env.SMS_API_KEY,
  };

  const restoreEnv = () => {
    for (const [k, v] of Object.entries(origTwilioEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };

  beforeAll(async () => {
    await connectDB();

    setEmailTransportOverride({
      verify: async () => true,
      sendMail: async () => ({ messageId: `<jest-voice-mail-${Date.now()}@queueless.test>` }),
    });

    fixture = await ensureJestOfficeFixture();
    const ts = Date.now();

    otherOffice = await Business.create({
      name: 'Jest Secondary Clinic',
      officeCode: `OFF-JEST-VOICE-${ts}`,
      category: 'hospital',
      address: '200 Other Wing Rd',
      city: 'Bengaluru',
      status: 'ACTIVE',
      isActive: true,
    });
    const otherService = await Service.create({
      business: otherOffice._id,
      name: 'Ortho Dept',
      prefix: 'ORT',
      averageServiceMinutes: 10,
      isActive: true,
    });
    await Queue.create({
      business: otherOffice._id,
      service: otherService._id,
      name: 'Ortho Queue',
      status: 'active',
    });

    const passwordHash = await User.hashPassword('Password123');
    const adminEmail = `jest_voice_admin_${ts}@example.com`;
    const otherAdminEmail = `jest_voice_other_${ts}@example.com`;
    createdEmails.push(adminEmail, otherAdminEmail);

    const officeAdmin = await User.create({
      name: 'Jest Voice Office Admin',
      email: adminEmail,
      passwordHash,
      role: 'OFFICE_ADMIN',
      assignedOffice: fixture.office._id,
      accountStatus: 'ACTIVE',
    });
    const otherAdmin = await User.create({
      name: 'Jest Other Office Admin',
      email: otherAdminEmail,
      passwordHash,
      role: 'OFFICE_ADMIN',
      assignedOffice: otherOffice._id,
      accountStatus: 'ACTIVE',
    });
    createdUserIds.push(officeAdmin._id, otherAdmin._id);

    const login1 = await request(app)
      .post('/api/auth/office-login')
      .send({ email: adminEmail, password: 'Password123' });
    officeAdminToken = login1.body.data.token;

    const login2 = await request(app)
      .post('/api/auth/office-login')
      .send({ email: otherAdminEmail, password: 'Password123' });
    otherOfficeAdminToken = login2.body.data.token;
  });

  afterEach(() => {
    setSmsTransportOverride(null);
    setTelephonyOverride(null);
    restoreEnv();
  });

  afterAll(async () => {
    setEmailTransportOverride(null);
    setSmsTransportOverride(null);
    setTelephonyOverride(null);
    restoreEnv();

    if (createdVoiceCallIds.length) {
      await VoiceCall.deleteMany({ _id: { $in: createdVoiceCallIds } });
    }
    if (createdTokenIds.length) {
      await VoiceCall.deleteMany({ tokenId: { $in: createdTokenIds } });
      await Notification.deleteMany({ token: { $in: createdTokenIds } });
      await ServiceHistory.deleteMany({ token: { $in: createdTokenIds } });
      await EmailLog.deleteMany({ token: { $in: createdTokenIds } });
      await Token.deleteMany({ _id: { $in: createdTokenIds } });
    }
    if (createdUserIds.length) {
      await Otp.deleteMany({ user: { $in: createdUserIds } });
      await AuditLog.deleteMany({ actor: { $in: createdUserIds } });
    }
    if (createdEmails.length) {
      await EmailLog.deleteMany({ email: { $in: createdEmails } });
      await User.deleteMany({ email: { $in: createdEmails } });
    }
    if (otherOffice) {
      await Queue.deleteMany({ business: otherOffice._id });
      await Service.deleteMany({ business: otherOffice._id });
      await Business.deleteOne({ _id: otherOffice._id });
    }
    await closeDatabaseConnection();
  });

  async function registerCustomer({ name, email, phone, countryCode = '+91' }) {
    createdEmails.push(email);
    const res = await request(app).post('/api/auth/register').send({
      name,
      email,
      password: 'Password123',
      phone,
      countryCode,
    });
    if (res.body?.data?.user?._id) {
      createdUserIds.push(res.body.data.user._id);
    }
    return res;
  }

  async function enableSmsMock() {
    setSmsTransportOverride(async ({ to, body }) => {
      sentSmsMessages.push({ to, body });
      return { sent: true, status: 'queued', provider: 'jest-mock-sms', providerMessageId: `SM${Date.now()}` };
    });
  }

  function enableTelephonyMock({ rejectWith = null, validateSignature = true } = {}) {
    setTelephonyOverride({
      initiateCall: async ({ to, callId }) => {
        if (rejectWith) throw rejectWith;
        const sid = `CA${Math.random().toString(16).slice(2, 14).toUpperCase()}`;
        initiatedProviderCalls.push({ to, callId, sid });
        return { provider: 'twilio', providerCallId: sid, providerStatus: 'queued' };
      },
      validateWebhook: () =>
        validateSignature
          ? { valid: true }
          : { valid: false, reason: 'Invalid mock webhook signature.' },
    });
  }

  // ---------------------------------------------------------------------------
  // 1. REGISTRATION, PHONE VALIDATION & OTP VERIFICATION
  // ---------------------------------------------------------------------------
  it('1. validates +91 customer mobile numbers on registration and rejects invalid ones', async () => {
    const badEmail = `jest_badphone_${Date.now()}@example.com`;
    const badRes = await registerCustomer({
      name: 'Invalid Phone User',
      email: badEmail,
      phone: '12345',
      countryCode: '+91',
    });
    expect(badRes.status).toBe(400);

    const goodEmail = `jest_goodphone_${Date.now()}@example.com`;
    const goodRes = await registerCustomer({
      name: 'Valid Indian Customer',
      email: goodEmail,
      phone: '9876543210',
      countryCode: '+91',
    });
    expect(goodRes.status).toBe(201);
    expect(goodRes.body.data.user.phoneNumber).toBe('+919876543210');
    expect(goodRes.body.data.user.phoneCountryCode).toBe('+91');
    expect(goodRes.body.data.user.phoneVerified).toBe(false);
    expect(goodRes.body.data.user.voiceReminderConsent).toBe(false);
  });

  it('2. returns honest 503 SMS_UNCONFIGURED when SMS provider is missing', async () => {
    delete process.env.SMS_PROVIDER;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;

    const email = `jest_nosms_${Date.now()}@example.com`;
    const reg = await registerCustomer({
      name: 'No SMS Provider User',
      email,
      phone: '9876543211',
    });
    const token = reg.body.data.token;

    const otpRes = await request(app)
      .post('/api/customer/phone/send-otp')
      .set('Authorization', `Bearer ${token}`)
      .send({ phoneNumber: '9876543211', countryCode: '+91' });

    expect(otpRes.status).toBe(503);
    expect(otpRes.body.success).toBe(false);
    expect(otpRes.body.code).toBe('SMS_UNCONFIGURED');
  });

  it('3. hashes SMS OTP, enforces wrong-attempt & expiry checks, verifies phone, resets on change & tracks consent', async () => {
    await enableSmsMock();
    const email = `jest_otpflow_${Date.now()}@example.com`;
    const reg = await registerCustomer({
      name: 'OTP Flow User',
      email,
      phone: '9876543212',
    });
    const token = reg.body.data.token;
    const userId = reg.body.data.user._id;

    // Consent blocked prior to verification
    const earlyConsent = await request(app)
      .patch('/api/customer/voice-consent')
      .set('Authorization', `Bearer ${token}`)
      .send({ voiceReminderConsent: true });
    expect(earlyConsent.status).toBe(400);

    // Send OTP
    const sendRes = await request(app)
      .post('/api/customer/phone/send-otp')
      .set('Authorization', `Bearer ${token}`)
      .send({ phoneNumber: '9876543212', countryCode: '+91' });
    expect(sendRes.status).toBe(200);

    const lastSms = sentSmsMessages[sentSmsMessages.length - 1];
    expect(lastSms.to).toBe('+919876543212');
    const otpMatch = lastSms.body.match(/\b(\d{6})\b/);
    expect(otpMatch).toBeTruthy();
    const realOtp = otpMatch[1];

    // Confirm stored OTP is hashed, not plaintext
    const otpDoc = await Otp.findOne({ phoneNumber: '+919876543212', purpose: 'PHONE_VERIFY' }).sort({ createdAt: -1 });
    expect(otpDoc).toBeTruthy();
    expect(otpDoc.otpHash).not.toBe(realOtp);

    // Wrong OTP attempt fails cleanly
    const wrongVerify = await request(app)
      .post('/api/customer/phone/verify-otp')
      .set('Authorization', `Bearer ${token}`)
      .send({ otp: '000000' });
    expect(wrongVerify.status).toBe(400);

    // Expired OTP rejected
    await Otp.updateOne({ _id: otpDoc._id }, { $set: { expiresAt: new Date(Date.now() - 10000) } });
    const expiredVerify = await request(app)
      .post('/api/customer/phone/verify-otp')
      .set('Authorization', `Bearer ${token}`)
      .send({ otp: realOtp });
    expect(expiredVerify.status).toBe(400);
    expect(expiredVerify.body.message).toMatch(/expired/i);

    // Backdate lastSentAt & createdAt to bypass 30s resend cooldown and issue fresh OTP
    await Otp.updateOne(
      { _id: otpDoc._id },
      { $set: { lastSentAt: new Date(Date.now() - 60000), createdAt: new Date(Date.now() - 60000) } }
    );
    const resendRes = await request(app)
      .post('/api/customer/phone/send-otp')
      .set('Authorization', `Bearer ${token}`)
      .send({ phoneNumber: '9876543212', countryCode: '+91' });
    expect(resendRes.status).toBe(200);
    const freshOtp = sentSmsMessages[sentSmsMessages.length - 1].body.match(/\b(\d{6})\b/)[1];

    // Verify OTP succeeds
    const verifyRes = await request(app)
      .post('/api/customer/phone/verify-otp')
      .set('Authorization', `Bearer ${token}`)
      .send({ otp: freshOtp });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.user.phoneVerified).toBe(true);
    expect(verifyRes.body.data.user.phoneVerifiedAt).toBeTruthy();

    // Enable consent succeeds once verified
    const consentOn = await request(app)
      .patch('/api/customer/voice-consent')
      .set('Authorization', `Bearer ${token}`)
      .send({ voiceReminderConsent: true });
    expect(consentOn.status).toBe(200);
    expect(consentOn.body.data.user.voiceReminderConsent).toBe(true);

    // Withdraw consent works
    const consentOff = await request(app)
      .patch('/api/customer/voice-consent')
      .set('Authorization', `Bearer ${token}`)
      .send({ voiceReminderConsent: false });
    expect(consentOff.status).toBe(200);
    expect(consentOff.body.data.user.voiceReminderConsent).toBe(false);
    expect(consentOff.body.data.user.voiceReminderOptOutAt).toBeTruthy();

    // Changing mobile revokes verification
    const changeRes = await request(app)
      .patch('/api/customer/phone')
      .set('Authorization', `Bearer ${token}`)
      .send({ phoneNumber: '9876543219', countryCode: '+91' });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.user.phoneVerified).toBe(false);

    const dbUser = await User.findById(userId).lean();
    expect(dbUser.phoneNumber).toBe('+919876543219');
    expect(dbUser.phoneVerified).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 2. AUTHORIZATION, ELIGIBILITY, OFFICE ISOLATION & TELEPHONY CONFIG CHECKS
  // ---------------------------------------------------------------------------
  it('4. enforces office scoping, registered User.phoneNumber lookup, consent checks, duplicate lock, and 503 when Twilio unconfigured', async () => {
    const ts = Date.now();
    const custEmail = `jest_elig_${ts}@example.com`;
    const reg = await registerCustomer({
      name: 'Eligibility Customer',
      email: custEmail,
      phone: '9876543220',
    });
    const custToken = reg.body.data.token;
    const custId = reg.body.data.user._id;

    // Book token linked to customer
    const bookRes = await request(app)
      .post(`/api/queues/${fixture.queue._id}/join`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ customerName: 'Eligibility Customer' });
    expect(bookRes.status).toBe(201);
    const tokenId = bookRes.body.data._id;
    createdTokenIds.push(tokenId);

    // Unverified customer rejected even with telephony mocked
    enableTelephonyMock();
    const unverifiedCall = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({ phoneNumber: '+919999999999' });
    expect(unverifiedCall.status).toBe(400);
    expect(unverifiedCall.body.message).toMatch(/verified/i);

    // Verify phone but leave voice consent false -> rejected
    await User.updateOne(
      { _id: custId },
      { $set: { phoneVerified: true, phoneVerifiedAt: new Date(), voiceReminderConsent: false } }
    );
    const noConsentCall = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({});
    expect(noConsentCall.status).toBe(400);
    expect(noConsentCall.body.message).toMatch(/consent/i);

    // Enable consent
    await User.updateOne(
      { _id: custId },
      { $set: { voiceReminderConsent: true, voiceReminderConsentAt: new Date(), voiceReminderOptOutAt: null } }
    );

    // Cross-office admin rejected with 403
    const crossOfficeCall = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${otherOfficeAdminToken}`)
      .send({});
    expect(crossOfficeCall.status).toBe(403);

    // Honest 503 when Twilio not configured & override cleared
    setTelephonyOverride(null);
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_PHONE_NUMBER;
    delete process.env.TWILIO_WEBHOOK_BASE_URL;
    const unconfRes = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({});
    expect(unconfRes.status).toBe(503);

    // With telephony mocked: initiates call strictly to registered User.phoneNumber (+919876543220), ignoring attacker req.body phone
    enableTelephonyMock();
    const callRes = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({ phoneNumber: '+910000000000' });
    expect(callRes.status).toBe(201);
    const callRecord = callRes.body.data;
    createdVoiceCallIds.push(callRecord._id);

    const lastProviderCall = initiatedProviderCalls[initiatedProviderCalls.length - 1];
    expect(lastProviderCall.to).toBe('+919876543220');

    // Duplicate active call blocked with 409
    const dupRes = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({});
    expect(dupRes.status).toBe(409);

    // Cross-office call record detail blocked with 403
    const crossDetail = await request(app)
      .get(`/api/office/voice-calls/${callRecord._id}`)
      .set('Authorization', `Bearer ${otherOfficeAdminToken}`);
    expect(crossDetail.status).toBe(403);
  });

  // ---------------------------------------------------------------------------
  // 3. SIGNED TWILIO WEBHOOKS, RECIPIENT PRIVACY & AI CONVERSATION INTENTS
  // ---------------------------------------------------------------------------
  it('5. rejects unsigned/forged webhooks with 403 and accepts valid Twilio HMAC signatures', async () => {
    // Test genuine Twilio signature validation without telephonyOverride
    setTelephonyOverride(null);
    process.env.TWILIO_AUTH_TOKEN = 'jest-secret-twilio-token';
    process.env.TWILIO_WEBHOOK_BASE_URL = 'https://api.queueless.test';

    const forgedRes = await request(app)
      .post('/api/voice/webhook/status?callId=VC-NONE')
      .type('form')
      .send({ CallSid: 'CA123', CallStatus: 'completed' });
    expect(forgedRes.status).toBe(403);

    const pathWithQuery = '/api/voice/webhook/status?callId=VC-NONEXISTENT';
    const fullUrl = `${process.env.TWILIO_WEBHOOK_BASE_URL}${pathWithQuery}`;
    const params = { CallSid: 'CA999', CallStatus: 'ringing' };
    const validSig = twilio.getExpectedTwilioSignature(process.env.TWILIO_AUTH_TOKEN, fullUrl, params);

    const signedRes = await request(app)
      .post(pathWithQuery)
      .set('X-Twilio-Signature', validSig)
      .type('form')
      .send(params);
    expect(signedRes.status).toBe(200);
  });

  it('6. handles recipient privacy check, running late delay extraction, unable-to-attend vs explicit cancellation confirmation, status callbacks & retries', async () => {
    const ts = Date.now();
    const custEmail = `jest_intents_${ts}@example.com`;
    const reg = await registerCustomer({
      name: 'Ravi Sharma',
      email: custEmail,
      phone: '9876543225',
    });
    const custToken = reg.body.data.token;
    await User.updateOne(
      { _id: reg.body.data.user._id },
      {
        $set: {
          phoneVerified: true,
          phoneVerifiedAt: new Date(),
          voiceReminderConsent: true,
          voiceReminderConsentAt: new Date(),
        },
      }
    );

    const bookRes = await request(app)
      .post(`/api/queues/${fixture.queue._id}/join`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ customerName: 'Ravi Sharma' });
    expect(bookRes.status).toBe(201);
    const tokenId = bookRes.body.data._id;
    createdTokenIds.push(tokenId);

    enableTelephonyMock();

    // Test A: Wrong recipient terminates without leaking token number/office
    const initWrong = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({});
    expect(initWrong.status).toBe(201);
    const callWrongId = initWrong.body.data.callId;
    createdVoiceCallIds.push(initWrong.body.data._id);

    const greetRes = await request(app)
      .post(`/api/voice/webhook/response?callId=${callWrongId}&stage=greeting`)
      .type('form')
      .send({});
    expect(greetRes.status).toBe(200);
    expect(greetRes.text).toContain('Ravi Sharma');
    expect(greetRes.text).not.toContain(bookRes.body.data.tokenNumber);

    const wrongPersonRes = await request(app)
      .post(`/api/voice/webhook/response?callId=${callWrongId}&stage=verify-recipient`)
      .type('form')
      .send({ SpeechResult: 'No wrong number' });
    expect(wrongPersonRes.status).toBe(200);
    expect(wrongPersonRes.text).toContain('<Hangup');
    const wrongCallDoc = await VoiceCall.findOne({ callId: callWrongId }).lean();
    expect(wrongCallDoc.callOutcome).toBe('WRONG_RECIPIENT');

    // Test B: Running Late ("I am 15 minutes late") + Repeat Details + Reschedule + Explicit Cancel
    const initLate = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({});
    expect(initLate.status).toBe(201);
    const callLateId = initLate.body.data.callId;
    createdVoiceCallIds.push(initLate.body.data._id);

    // Confirm recipient
    const verifiedRes = await request(app)
      .post(`/api/voice/webhook/response?callId=${callLateId}&stage=verify-recipient`)
      .type('form')
      .send({ SpeechResult: 'Yes speaking' });
    expect(verifiedRes.status).toBe(200);
    expect(verifiedRes.text).toContain('Q L, dash, J S T');

    // Ask to repeat details
    const repeatRes = await request(app)
      .post(`/api/voice/webhook/response?callId=${callLateId}&stage=handle-intent`)
      .type('form')
      .send({ SpeechResult: 'Can you please repeat details' });
    expect(repeatRes.status).toBe(200);
    expect(repeatRes.text).toContain('<Gather');
    expect(repeatRes.text).toContain('Q L, dash, J S T');

    // Unclear once -> asks for clarification; still not terminal
    const unclearOnce = await request(app)
      .post(`/api/voice/webhook/response?callId=${callLateId}&stage=handle-intent`)
      .type('form')
      .send({ SpeechResult: 'mumble static noise' });
    expect(unclearOnce.status).toBe(200);
    expect(unclearOnce.text).toContain('did not catch that clearly');

    // Say "I am 15 minutes late"
    const lateRes = await request(app)
      .post(`/api/voice/webhook/response?callId=${callLateId}&stage=handle-intent`)
      .type('form')
      .send({ SpeechResult: 'I am 15 minutes late' });
    expect(lateRes.status).toBe(200);
    expect(lateRes.text).toContain('<Hangup');

    const tokenAfterLate = await Token.findById(tokenId).lean();
    expect(tokenAfterLate.arrivalConfirmation).toBe('RUNNING_LATE');
    expect(tokenAfterLate.expectedDelayMinutes).toBe(15);
    expect(tokenAfterLate.status).toBe('waiting'); // not cancelled

    // Test C: Status callback NO_ANSWER + idempotency + retry + explicit cancellation ("9")
    const initRetryFlow = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({});
    expect(initRetryFlow.status).toBe(201);
    const callNoAns = initRetryFlow.body.data;
    createdVoiceCallIds.push(callNoAns._id);

    const statusPayload = { CallSid: callNoAns.providerCallId, CallStatus: 'no-answer', SequenceNumber: '1' };
    const status1 = await request(app)
      .post(`/api/voice/webhook/status?callId=${callNoAns.callId}`)
      .type('form')
      .send(statusPayload);
    expect(status1.status).toBe(200);
    expect(status1.body.duplicate).toBe(false);

    // Duplicate webhook retry should be ignored idempotently
    const statusDup = await request(app)
      .post(`/api/voice/webhook/status?callId=${callNoAns.callId}`)
      .type('form')
      .send(statusPayload);
    expect(statusDup.status).toBe(200);
    expect(statusDup.body.duplicate).toBe(true);

    // Retry call works
    const retryRes = await request(app)
      .post(`/api/office/voice-calls/${callNoAns._id}/retry`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({});
    expect(retryRes.status).toBe(201);
    const retriedCall = retryRes.body.data;
    createdVoiceCallIds.push(retriedCall._id);
    expect(retriedCall.retryCount).toBe(1);

    // Verify recipient -> request cancel -> MUST ask for explicit confirmation -> press 9 cancels token
    await request(app)
      .post(`/api/voice/webhook/response?callId=${retriedCall.callId}&stage=verify-recipient`)
      .type('form')
      .send({ Digits: '1' });

    const cancelPromptRes = await request(app)
      .post(`/api/voice/webhook/response?callId=${retriedCall.callId}&stage=handle-intent`)
      .type('form')
      .send({ SpeechResult: 'I want to cancel my booking' });
    expect(cancelPromptRes.status).toBe(200);
    expect(cancelPromptRes.text).toContain('confirm cancellation');

    // Verify token NOT cancelled yet before confirmation
    const tokenBeforeConfirm = await Token.findById(tokenId).lean();
    expect(tokenBeforeConfirm.status).toBe('waiting');

    const cancelConfirmRes = await request(app)
      .post(`/api/voice/webhook/response?callId=${retriedCall.callId}&stage=handle-intent`)
      .type('form')
      .send({ Digits: '9' });
    expect(cancelConfirmRes.status).toBe(200);
    expect(cancelConfirmRes.text).toContain('has been cancelled');

    const tokenAfterCancel = await Token.findById(tokenId).lean();
    expect(tokenAfterCancel.status).toBe('cancelled');
  });

  // ---------------------------------------------------------------------------
  // 4. COMPLETE END-TO-END FLOW: REGISTER -> OTP -> CONSENT -> BOOK -> OFFICE CALL -> CONFIRM ARRIVAL
  // ---------------------------------------------------------------------------
  it('7. runs full end-to-end flow from customer OTP verification to confirmed arrival and transcript inspection', async () => {
    await enableSmsMock();
    enableTelephonyMock();

    const ts = Date.now();
    const custEmail = `jest_e2e_voice_${ts}@example.com`;
    const reg = await registerCustomer({
      name: 'Ananya Verma',
      email: custEmail,
      phone: '9876543230',
      countryCode: '+91',
    });
    expect(reg.status).toBe(201);
    const custToken = reg.body.data.token;

    // Verify OTP via SMS
    await request(app)
      .post('/api/customer/phone/send-otp')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ phoneNumber: '9876543230', countryCode: '+91' });
    const otp = sentSmsMessages[sentSmsMessages.length - 1].body.match(/\b(\d{6})\b/)[1];

    const verifyRes = await request(app)
      .post('/api/customer/phone/verify-otp')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ otp });
    expect(verifyRes.status).toBe(200);

    // Enable AI voice reminder consent
    const consentRes = await request(app)
      .patch('/api/customer/voice-consent')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ voiceReminderConsent: true });
    expect(consentRes.status).toBe(200);

    // Book token
    const bookRes = await request(app)
      .post(`/api/queues/${fixture.queue._id}/join`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ customerName: 'Ananya Verma' });
    expect(bookRes.status).toBe(201);
    const tokenId = bookRes.body.data._id;
    createdTokenIds.push(tokenId);

    // Office fetches AI Customer Calls dashboard and sees eligible booking with masked phone
    const officeListRes = await request(app)
      .get(`/api/office/voice-calls?officeId=${fixture.office._id}&filter=today`)
      .set('Authorization', `Bearer ${officeAdminToken}`);
    expect(officeListRes.status).toBe(200);
    const bookingRow = officeListRes.body.data.bookings.find((b) => b._id === tokenId);
    expect(bookingRow).toBeTruthy();
    expect(bookingRow.callEligible).toBe(true);
    expect(bookingRow.registeredPhoneMasked).toMatch(/\*+3230/);

    // Initiate call
    const callInitRes = await request(app)
      .post(`/api/office/voice-calls/${tokenId}/initiate`)
      .set('Authorization', `Bearer ${officeAdminToken}`)
      .send({});
    expect(callInitRes.status).toBe(201);
    const voiceCall = callInitRes.body.data;
    createdVoiceCallIds.push(voiceCall._id);

    // Greeting -> Verify Recipient -> Confirm Arrival -> Status Completed
    await request(app)
      .post(`/api/voice/webhook/response?callId=${voiceCall.callId}&stage=greeting`)
      .type('form')
      .send({});

    await request(app)
      .post(`/api/voice/webhook/response?callId=${voiceCall.callId}&stage=verify-recipient`)
      .type('form')
      .send({ SpeechResult: 'Yes speaking' });

    const confirmRes = await request(app)
      .post(`/api/voice/webhook/response?callId=${voiceCall.callId}&stage=handle-intent`)
      .type('form')
      .send({ SpeechResult: 'Yes I am coming' });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.text).toContain('confirming your arrival');

    await request(app)
      .post(`/api/voice/webhook/status?callId=${voiceCall.callId}`)
      .type('form')
      .send({ CallSid: voiceCall.providerCallId, CallStatus: 'completed', CallDuration: '28', SequenceNumber: '9' });

    // Verify token status + arrival confirmation in DB
    const updatedToken = await Token.findById(tokenId).lean();
    expect(updatedToken.arrivalConfirmation).toBe('CONFIRMED');
    expect(updatedToken.lastCallStatus).toBe('COMPLETED');

    // Office fetches transcript & statistics
    const transcriptRes = await request(app)
      .get(`/api/office/voice-calls/${voiceCall._id}/transcript`)
      .set('Authorization', `Bearer ${officeAdminToken}`);
    expect(transcriptRes.status).toBe(200);
    expect(transcriptRes.body.data.detectedIntent).toBe('ARRIVAL_CONFIRMED');
    expect(transcriptRes.body.data.transcript.length).toBeGreaterThanOrEqual(4);
  });
});
