import crypto from 'crypto';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

import { connectDB, closeDatabaseConnection } from '../config/db.js';
import User from '../models/User.js';
import Business from '../models/Business.js';
import Service from '../models/Service.js';
import Queue from '../models/Queue.js';
import Token from '../models/Token.js';
import Staff from '../models/Staff.js';
import Counter from '../models/Counter.js';
import Notification from '../models/Notification.js';
import ServiceHistory from '../models/ServiceHistory.js';
import Feedback from '../models/Feedback.js';
import AuditLog from '../models/AuditLog.js';

import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config();

const INITIAL_VENUES_DATA = [
  {
    name: 'Apollo Health Supercenter',
    officeCode: 'OFF-APOLLO-01',
    category: 'hospital',
    categoryName: 'Hospital',
    address: 'Sector 4, Central Avenue, Tech City',
    city: 'Tech City',
    contactEmail: 'desk@apollohealth.queueless.com',
    contactPhone: '+1 555-2100',
    rating: 4.8,
    reviewsCount: 342,
    openHours: '08:00 AM - 08:00 PM',
    numberOfCounters: 4,
    image: 'https://images.unsplash.com/photo-1586773860418-d37222d8fce3?auto=format&fit=crop&w=600&q=80',
    departments: [
      { name: 'General OPD', avgTime: 10, prefix: 'OPD', description: 'Outpatient primary medical consultations and triage.' },
      { name: 'Pediatrics', avgTime: 15, prefix: 'PED', description: 'Child health specialists and immunization counter.' },
      { name: 'Diagnostics & Blood Test', avgTime: 8, prefix: 'LAB', description: 'Pathology sample collection and lab reports.' },
      { name: 'Pharmacy Counter', avgTime: 5, prefix: 'PHARM', description: 'Prescription dispensing and medication counseling.' },
    ],
    peakHours: ['10:00 AM - 12:30 PM', '04:00 PM - 06:30 PM'],
    aiTip: 'Queue velocity is 22% faster during 02:00 PM - 03:30 PM today.',
  },
  {
    name: 'National Apex Premier Bank',
    officeCode: 'OFF-BANK-02',
    category: 'bank',
    categoryName: 'Bank',
    address: 'Financial Hub, 5th Main Street',
    city: 'Metropolis',
    contactEmail: 'branch@apexbank.queueless.com',
    contactPhone: '+1 555-2200',
    rating: 4.6,
    reviewsCount: 219,
    openHours: '09:30 AM - 04:30 PM',
    numberOfCounters: 4,
    image: 'https://images.unsplash.com/photo-1541354329998-f4d9a9f9297f?auto=format&fit=crop&w=600&q=80',
    departments: [
      { name: 'Cash Deposit & Withdrawal', avgTime: 5, prefix: 'CASH', description: 'Teller cash transactions and demand drafts.' },
      { name: 'Loans & Mortgages', avgTime: 20, prefix: 'LOAN', description: 'Personal, home, and business loan advisory.' },
      { name: 'Account Opening & KYC', avgTime: 12, prefix: 'KYC', description: 'New account onboarding and document verification.' },
      { name: 'Forex & High Net Value', avgTime: 15, prefix: 'HNV', description: 'Foreign exchange and priority banking desk.' },
    ],
    peakHours: ['11:00 AM - 01:30 PM'],
    aiTip: 'Cash counters move fast! Average wait time is currently under 10 minutes.',
  },
  {
    name: 'Urban Blade Stylists & Spa',
    officeCode: 'OFF-SALON-03',
    category: 'salon',
    categoryName: 'Salon & Spa',
    address: 'Lifestyle Plaza, 3rd Floor',
    city: 'Tech City',
    contactEmail: 'care@urbanblade.queueless.com',
    contactPhone: '+1 555-2300',
    rating: 4.9,
    reviewsCount: 184,
    openHours: '10:00 AM - 09:00 PM',
    numberOfCounters: 3,
    image: 'https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=600&q=80',
    departments: [
      { name: 'Haircut & Styling', avgTime: 20, prefix: 'HAIR', description: 'Precision haircut, wash, and blow-dry.' },
      { name: 'Facial & Skincare', avgTime: 35, prefix: 'SKIN', description: 'Deep cleansing facial and dermal therapy.' },
      { name: 'Beard Grooming', avgTime: 15, prefix: 'BEARD', description: 'Hot towel shave and beard sculpting.' },
    ],
    peakHours: ['05:00 PM - 08:30 PM'],
    aiTip: 'Stylist Counter #2 has an open slot coming up in 15 mins.',
  },
  {
    name: 'Passport & Regional Citizen Kendra',
    officeCode: 'OFF-GOVT-04',
    category: 'govt',
    categoryName: 'Govt Office',
    address: 'Civic Center Complex, Building B',
    city: 'Capital Region',
    contactEmail: 'seva@citizenkendra.queueless.com',
    contactPhone: '+1 555-2400',
    rating: 4.2,
    reviewsCount: 420,
    openHours: '09:00 AM - 05:00 PM',
    numberOfCounters: 4,
    image: 'https://images.unsplash.com/photo-1577495508048-b635879837f1?auto=format&fit=crop&w=600&q=80',
    departments: [
      { name: 'Passport Renewal Desk', avgTime: 15, prefix: 'PASS', description: 'Application submission and passport renewal.' },
      { name: 'Biometrics Verification', avgTime: 6, prefix: 'BIO', description: 'Fingerprint and photograph capture.' },
      { name: 'Citizen Document Attestation', avgTime: 10, prefix: 'DOC', description: 'Official document verification and attestation.' },
    ],
    peakHours: ['10:00 AM - 01:00 PM'],
    aiTip: 'Post-lunch slots (02:00 PM - 03:30 PM) experience 30% shorter waiting lines.',
  },
  {
    name: 'Metro Central Express Cafeteria',
    officeCode: 'OFF-CAFE-05',
    category: 'cafeteria',
    categoryName: 'Cafeteria',
    address: 'Tech Park Block C, Ground Floor',
    city: 'Tech City',
    contactEmail: 'orders@metrocafe.queueless.com',
    contactPhone: '+1 555-2500',
    rating: 4.5,
    reviewsCount: 156,
    openHours: '08:00 AM - 10:00 PM',
    numberOfCounters: 3,
    image: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=600&q=80',
    departments: [
      { name: 'Specialty Coffee & Bakery', avgTime: 4, prefix: 'CAFE', description: 'Espresso bar and artisan pastries.' },
      { name: 'Hot Meals & Lunch Buffet', avgTime: 7, prefix: 'MEAL', description: 'Prepared hot meals and combo platters.' },
      { name: 'Fresh Juices & Salads', avgTime: 4, prefix: 'JUICE', description: 'Cold-pressed juices and customizable salad bowls.' },
    ],
    peakHours: ['01:00 PM - 02:30 PM', '05:30 PM - 07:00 PM'],
    aiTip: 'Express Coffee Counter is currently clear with 0 queue length.',
  },
];

async function seedDatabase() {
  try {
    console.log('🌱 Starting QueueLess Database Seeding...');
    await connectDB();

    // 1. Clear existing collections
    console.log('🧹 Purging previous demo data...');
    await Promise.all([
      User.deleteMany({}),
      Business.deleteMany({}),
      Service.deleteMany({}),
      Queue.deleteMany({}),
      Token.deleteMany({}),
      Staff.deleteMany({}),
      Counter.deleteMany({}),
      Notification.deleteMany({}),
      ServiceHistory.deleteMany({}),
      Feedback.deleteMany({}),
      AuditLog.deleteMany({}),
    ]);

    // 2. Seed Core Users
    console.log('👤 Creating demo users and role-based accounts...');
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash('password123', salt);

    const superAdminUser = await User.create({
      name: 'Super Administrator',
      email: 'superadmin@queueless.com',
      passwordHash,
      role: 'SUPER_ADMIN',
      phone: '+1 555-0001',
      accountStatus: 'ACTIVE',
    });

    const customerUser = await User.create({
      name: 'Alex Johnson',
      email: 'customer@queueless.com',
      passwordHash,
      role: 'customer',
      phone: '+1 555-0102',
      accountStatus: 'ACTIVE',
    });

    // 3. Seed Offices (Businesses), Services, Queues, Counters, and Historical Records
    console.log('🏢 Creating offices, services, counters, and live queues...');
    const createdOffices = [];
    const createdServicesByOffice = {};
    const createdQueuesByOffice = {};
    const createdCountersByOffice = {};

    for (const vData of INITIAL_VENUES_DATA) {
      const office = await Business.create({
        name: vData.name,
        officeCode: vData.officeCode,
        category: vData.category,
        categoryName: vData.categoryName,
        address: vData.address,
        city: vData.city,
        contactEmail: vData.contactEmail,
        contactPhone: vData.contactPhone,
        contactDetails: {
          email: vData.contactEmail,
          phone: vData.contactPhone,
        },
        numberOfCounters: vData.numberOfCounters,
        rating: vData.rating,
        reviewsCount: vData.reviewsCount,
        openHours: vData.openHours,
        operatingHours: vData.openHours,
        peakHours: vData.peakHours,
        aiTip: vData.aiTip,
        image: vData.image,
        owner: superAdminUser._id,
        status: 'ACTIVE',
        isActive: true,
      });

      createdOffices.push(office);
      createdServicesByOffice[office._id.toString()] = [];
      createdQueuesByOffice[office._id.toString()] = [];
      createdCountersByOffice[office._id.toString()] = [];

      for (const dept of vData.departments) {
        const service = await Service.create({
          business: office._id,
          name: dept.name,
          description: dept.description,
          prefix: dept.prefix,
          averageServiceMinutes: dept.avgTime,
          availability: 'AVAILABLE',
          isActive: true,
          tokenConfig: {
            prefix: dept.prefix,
            startNumber: 100,
            maxDailyTokens: 500,
            priorityEnabled: true,
          },
        });
        createdServicesByOffice[office._id.toString()].push(service);

        const queue = await Queue.create({
          business: office._id,
          service: service._id,
          name: `${dept.name} Queue`,
          activeCounters: 2,
          totalCounters: vData.numberOfCounters,
          tokenSequence: 100,
          status: 'active',
        });
        createdQueuesByOffice[office._id.toString()].push(queue);

        // Historical data for analytics & prediction engine
        for (let i = 0; i < 15; i++) {
          const hour = 8 + (i % 11);
          const waitMins = Math.floor(Math.random() * 12 + 4);
          const serviceMins = Math.floor(dept.avgTime + (Math.random() * 6 - 3));
          const histDate = new Date(Date.now() - (15 - i) * 3600000);

          await ServiceHistory.create({
            token: new mongoose.Types.ObjectId(),
            business: office._id,
            service: service._id,
            queue: queue._id,
            tokenNumber: `QL-${dept.prefix}-${80 + i}`,
            customerName: `Visitor #${80 + i}`,
            assignedCounter: `Counter ${(i % vData.numberOfCounters) + 1}`,
            waitDurationMins: Math.max(2, waitMins),
            serviceDurationMins: Math.max(3, serviceMins),
            date: histDate,
            hourOfDay: hour,
            dayOfWeek: histDate.getDay(),
            status: i === 14 ? 'skipped' : 'completed',
          });
        }
      }

      // Create Counter documents for this office
      const svcList = createdServicesByOffice[office._id.toString()];
      for (let c = 1; c <= vData.numberOfCounters; c++) {
        const counter = await Counter.create({
          office: office._id,
          counterNumber: c,
          name: `Counter ${c}`,
          assignedService: svcList[(c - 1) % svcList.length]?._id || null,
          status: c <= vData.numberOfCounters - 1 ? 'OPEN' : 'PAUSED',
        });
        createdCountersByOffice[office._id.toString()].push(counter);
      }
    }

    // 4. Create Office Admins & Staff linked to Offices & Counters
    const apollo = createdOffices[0];
    const bank = createdOffices[1];
    const apolloCounters = createdCountersByOffice[apollo._id.toString()];
    const apolloServices = createdServicesByOffice[apollo._id.toString()];
    const bankCounters = createdCountersByOffice[bank._id.toString()];
    const bankServices = createdServicesByOffice[bank._id.toString()];

    // Legacy 'admin@queueless.com' & 'staff@queueless.com' bound to Apollo Health Supercenter
    const legacyAdmin = await User.create({
      name: 'System Admin',
      email: 'admin@queueless.com',
      passwordHash,
      role: 'admin',
      phone: '+1 555-0100',
      assignedOffice: apollo._id,
      accountStatus: 'ACTIVE',
    });

    const legacyStaff = await User.create({
      name: 'Service Staff Desk',
      email: 'staff@queueless.com',
      passwordHash,
      role: 'staff',
      phone: '+1 555-0101',
      assignedOffice: apollo._id,
      assignedCounter: 'Counter 1',
      accountStatus: 'ACTIVE',
    });

    // Dedicated Enterprise Office Panel demo accounts
    const apolloOfficeAdmin = await User.create({
      name: 'Dr. Priya Nair (Apollo Admin)',
      email: 'officeadmin@queueless.com',
      passwordHash,
      role: 'OFFICE_ADMIN',
      phone: '+1 555-0200',
      assignedOffice: apollo._id,
      accountStatus: 'ACTIVE',
    });

    const apolloOfficeStaff = await User.create({
      name: 'Marcus Chen (Counter 1)',
      email: 'officestaff@queueless.com',
      passwordHash,
      role: 'OFFICE_STAFF',
      phone: '+1 555-0201',
      assignedOffice: apollo._id,
      assignedCounter: 'Counter 1',
      accountStatus: 'ACTIVE',
    });

    const apolloStaff2 = await User.create({
      name: 'Elena Rostova (Counter 2)',
      email: 'elena.apollo@queueless.com',
      passwordHash,
      role: 'OFFICE_STAFF',
      phone: '+1 555-0202',
      assignedOffice: apollo._id,
      assignedCounter: 'Counter 2',
      accountStatus: 'ACTIVE',
    });

    const hospitalAdminUser = await User.create({
      name: 'Dr. Kavita Rao (Hospital Admin)',
      email: 'hospitaladmin@queueless.com',
      passwordHash,
      role: 'HOSPITAL_ADMIN',
      phone: '+1 555-0210',
      assignedOffice: apollo._id,
      accountStatus: 'ACTIVE',
    });

    const hospitalStaffUser = await User.create({
      name: 'Dr. Ananya Verma (Pediatrics)',
      email: 'hospitalstaff@queueless.com',
      passwordHash,
      role: 'HOSPITAL_STAFF',
      phone: '+1 555-0211',
      assignedOffice: apollo._id,
      assignedCounter: 'Counter 3',
      accountStatus: 'ACTIVE',
    });

    const bankAdmin = await User.create({
      name: 'Vikram Mehta (Bank Admin)',
      email: 'bankadmin@queueless.com',
      passwordHash,
      role: 'OFFICE_ADMIN',
      phone: '+1 555-0300',
      assignedOffice: bank._id,
      accountStatus: 'ACTIVE',
    });

    const bankStaff = await User.create({
      name: 'Sarah Jenkins (Bank Teller)',
      email: 'bankstaff@queueless.com',
      passwordHash,
      role: 'OFFICE_STAFF',
      phone: '+1 555-0301',
      assignedOffice: bank._id,
      assignedCounter: 'Counter 1',
      accountStatus: 'ACTIVE',
    });

    apollo.officeAdmin = apolloOfficeAdmin._id;
    await apollo.save();
    bank.officeAdmin = bankAdmin._id;
    await bank.save();

    // Staff records
    const staff1 = await Staff.create({
      user: apolloOfficeStaff._id,
      name: apolloOfficeStaff.name,
      email: apolloOfficeStaff.email,
      phone: apolloOfficeStaff.phone,
      office: apollo._id,
      assignedCounter: 'Counter 1',
      assignedCounterId: apolloCounters[0]._id,
      assignedServices: [apolloServices[0]._id],
      role: 'OFFICE_STAFF',
      status: 'ACTIVE',
    });

    const staff2 = await Staff.create({
      user: apolloStaff2._id,
      name: apolloStaff2.name,
      email: apolloStaff2.email,
      phone: apolloStaff2.phone,
      office: apollo._id,
      assignedCounter: 'Counter 2',
      assignedCounterId: apolloCounters[1]._id,
      assignedServices: [apolloServices[1]._id],
      role: 'OFFICE_STAFF',
      status: 'ACTIVE',
    });

    await Staff.create({
      user: legacyStaff._id,
      name: legacyStaff.name,
      email: legacyStaff.email,
      phone: legacyStaff.phone,
      office: apollo._id,
      assignedCounter: 'Counter 3',
      assignedCounterId: apolloCounters[2]._id,
      assignedServices: [apolloServices[2]._id],
      role: 'OFFICE_STAFF',
      status: 'ACTIVE',
    });

    await Staff.create({
      user: apolloOfficeAdmin._id,
      name: apolloOfficeAdmin.name,
      email: apolloOfficeAdmin.email,
      phone: apolloOfficeAdmin.phone,
      office: apollo._id,
      role: 'OFFICE_ADMIN',
      status: 'ACTIVE',
    });

    await Staff.create({
      user: hospitalAdminUser._id,
      name: hospitalAdminUser.name,
      email: hospitalAdminUser.email,
      phone: hospitalAdminUser.phone,
      office: apollo._id,
      role: 'HOSPITAL_ADMIN',
      isDoctor: true,
      specialization: 'Medical Superintendent',
      status: 'ACTIVE',
    });

    await Staff.create({
      user: hospitalStaffUser._id,
      name: hospitalStaffUser.name,
      email: hospitalStaffUser.email,
      phone: hospitalStaffUser.phone,
      office: apollo._id,
      assignedCounter: 'Counter 3',
      assignedCounterId: apolloCounters[2]._id,
      assignedServices: [apolloServices[1]._id],
      role: 'HOSPITAL_STAFF',
      isDoctor: true,
      specialization: 'Senior Pediatrician',
      status: 'ACTIVE',
    });

    const bStaff1 = await Staff.create({
      user: bankStaff._id,
      name: bankStaff.name,
      email: bankStaff.email,
      phone: bankStaff.phone,
      office: bank._id,
      assignedCounter: 'Counter 1',
      assignedCounterId: bankCounters[0]._id,
      assignedServices: [bankServices[0]._id],
      role: 'OFFICE_STAFF',
      status: 'ACTIVE',
    });

    await Staff.create({
      user: bankAdmin._id,
      name: bankAdmin.name,
      email: bankAdmin.email,
      phone: bankAdmin.phone,
      office: bank._id,
      role: 'OFFICE_ADMIN',
      status: 'ACTIVE',
    });

    // Link counters to staff
    apolloCounters[0].assignedStaff = staff1._id;
    apolloCounters[0].assignedStaffUser = apolloOfficeStaff._id;
    await apolloCounters[0].save();

    apolloCounters[1].assignedStaff = staff2._id;
    apolloCounters[1].assignedStaffUser = apolloStaff2._id;
    await apolloCounters[1].save();

    bankCounters[0].assignedStaff = bStaff1._id;
    bankCounters[0].assignedStaffUser = bankStaff._id;
    await bankCounters[0].save();

    // 5. Seed Realistic Today's Live Tokens for Apollo & Bank
    const todayStr = new Date().toISOString().slice(0, 10);
    const apolloOpdQueue = createdQueuesByOffice[apollo._id.toString()][0];
    const apolloOpdSvc = apolloServices[0];

    const sampleTokens = [
      {
        tokenNumber: 'QL-OPD-101',
        sequenceNumber: 101,
        customerName: 'Rohan Sharma',
        phone: '+1 555-8801',
        status: 'completed',
        assignedCounter: 'Counter 1',
        assignedStaff: apolloOfficeStaff._id,
        assignedStaffName: apolloOfficeStaff.name,
        joinedAt: new Date(Date.now() - 95 * 60000),
        calledAt: new Date(Date.now() - 80 * 60000),
        serviceStartedAt: new Date(Date.now() - 78 * 60000),
        completedAt: new Date(Date.now() - 68 * 60000),
        position: 1,
        peopleAhead: 0,
        estimatedWaitMinutes: 0,
      },
      {
        tokenNumber: 'QL-OPD-102',
        sequenceNumber: 102,
        customerName: 'Meera Kapoor',
        phone: '+1 555-8802',
        status: 'serving',
        assignedCounter: 'Counter 1',
        assignedCounterId: apolloCounters[0]._id,
        assignedStaff: apolloOfficeStaff._id,
        assignedStaffName: apolloOfficeStaff.name,
        joinedAt: new Date(Date.now() - 32 * 60000),
        calledAt: new Date(Date.now() - 10 * 60000),
        serviceStartedAt: new Date(Date.now() - 8 * 60000),
        position: 1,
        peopleAhead: 0,
        estimatedWaitMinutes: 0,
      },
      {
        tokenNumber: 'QL-OPD-103',
        sequenceNumber: 103,
        customerName: 'Daniel Brooks',
        phone: '+1 555-8803',
        status: 'calling',
        assignedCounter: 'Counter 2',
        assignedCounterId: apolloCounters[1]._id,
        assignedStaff: apolloStaff2._id,
        assignedStaffName: apolloStaff2.name,
        joinedAt: new Date(Date.now() - 22 * 60000),
        calledAt: new Date(Date.now() - 2 * 60000),
        position: 1,
        peopleAhead: 0,
        estimatedWaitMinutes: 0,
      },
      {
        tokenNumber: 'QL-OPD-104',
        sequenceNumber: 104,
        customerName: 'Alex Johnson',
        phone: '+1 555-0102',
        user: customerUser._id,
        status: 'waiting',
        isPriority: true,
        priorityReason: 'Senior Citizen',
        priorityCategory: 'Senior Citizen',
        priorityStatus: 'verified',
        joinedAt: new Date(Date.now() - 14 * 60000),
        position: 2,
        peopleAhead: 1,
        estimatedWaitMinutes: 5,
      },
      {
        tokenNumber: 'QL-OPD-105',
        sequenceNumber: 105,
        customerName: 'Sophia Patel',
        phone: '+1 555-8805',
        status: 'waiting',
        joinedAt: new Date(Date.now() - 9 * 60000),
        position: 3,
        peopleAhead: 2,
        estimatedWaitMinutes: 10,
      },
      {
        tokenNumber: 'QL-OPD-106',
        sequenceNumber: 106,
        customerName: 'Liam OConnor',
        phone: '+1 555-8806',
        status: 'skipped',
        assignedCounter: 'Counter 1',
        joinedAt: new Date(Date.now() - 55 * 60000),
        calledAt: new Date(Date.now() - 40 * 60000),
        skippedAt: new Date(Date.now() - 35 * 60000),
        position: 1,
        peopleAhead: 0,
        estimatedWaitMinutes: 0,
      },
    ];

    let servingTokenId = null;
    for (const tData of sampleTokens) {
      const hash = crypto.randomBytes(16).toString('hex');
      const created = await Token.create({
        ...tData,
        queue: apolloOpdQueue._id,
        business: apollo._id,
        service: apolloOpdSvc._id,
        bookingDate: todayStr,
        qrTokenHash: hash,
        qrCodeData: `http://localhost:5173/token/${tData.tokenNumber}?hash=${hash}`,
      });
      if (tData.status === 'serving') servingTokenId = created._id;
    }

    apolloOpdQueue.tokenSequence = 106;
    apolloOpdQueue.currentServingToken = servingTokenId;
    await apolloOpdQueue.save();

    if (servingTokenId) {
      apolloCounters[0].currentToken = servingTokenId;
      await apolloCounters[0].save();
    }

    // Bank sample token
    const bankQueue = createdQueuesByOffice[bank._id.toString()][0];
    const bankSvc = bankServices[0];
    const bankHash = crypto.randomBytes(16).toString('hex');
    await Token.create({
      tokenNumber: 'QL-CASH-101',
      sequenceNumber: 101,
      queue: bankQueue._id,
      business: bank._id,
      service: bankSvc._id,
      customerName: 'Neha Verma',
      phone: '+1 555-9901',
      status: 'waiting',
      bookingDate: todayStr,
      position: 1,
      peopleAhead: 0,
      estimatedWaitMinutes: 5,
      qrTokenHash: bankHash,
      qrCodeData: `http://localhost:5173/token/QL-CASH-101?hash=${bankHash}`,
      joinedAt: new Date(Date.now() - 5 * 60000),
    });
    bankQueue.tokenSequence = 101;
    await bankQueue.save();

    // Seed sample Feedback & AuditLog
    await Feedback.create([
      {
        office: apollo._id,
        service: apolloOpdSvc._id,
        customerName: 'Rohan Sharma',
        rating: 5,
        comment: 'Smooth remote token check-in and minimal wait time.',
        category: 'OVERALL',
      },
      {
        office: apollo._id,
        service: apolloServices[2]._id,
        customerName: 'Priya Verma',
        rating: 4,
        comment: 'Lab counter staff were helpful and quick.',
        category: 'STAFF_BEHAVIOR',
      },
    ]);

    await AuditLog.create([
      {
        actor: apolloOfficeAdmin._id,
        actorName: apolloOfficeAdmin.name,
        actorRole: 'OFFICE_ADMIN',
        office: apollo._id,
        action: 'OFFICE_INITIALIZED',
        entityType: 'Office',
        entityId: apollo._id.toString(),
        summary: 'Apollo Health Supercenter configured with 4 counters and 4 services',
      },
      {
        actor: apolloOfficeStaff._id,
        actorName: apolloOfficeStaff.name,
        actorRole: 'OFFICE_STAFF',
        office: apollo._id,
        action: 'TOKEN_COMPLETED',
        entityType: 'Token',
        entityId: 'QL-OPD-101',
        summary: 'Completed service for Token QL-OPD-101 at Counter 1',
      },
    ]);

    console.log('\n======================================================');
    console.log('✅ QueueLess Database Successfully Seeded!');
    console.log('======================================================');
    console.log('🔑 Customer & Legacy Credentials:');
    console.log('   Customer:     customer@queueless.com    / password123');
    console.log('   Legacy Staff: staff@queueless.com       / password123');
    console.log('   Legacy Admin: admin@queueless.com       / password123');
    console.log('\n🏢 Office Management Panel Credentials:');
    console.log('   Super Admin:  superadmin@queueless.com  / password123');
    console.log('   Office Admin: officeadmin@queueless.com / password123 (Apollo Health)');
    console.log('   Office Staff: officestaff@queueless.com / password123 (Apollo Counter 1)');
    console.log('   Bank Admin:   bankadmin@queueless.com   / password123 (National Apex Bank)');
    console.log('======================================================\n');

    await closeDatabaseConnection();
    process.exit(0);
  } catch (error) {
    console.error('❌ Database seeding failed:', error);
    process.exit(1);
  }
}

seedDatabase();
