import { Business, Service, Queue, Counter } from '../../models/index.js';

/**
 * Ensures an isolated Hospital Office + Service + Active Queue + Counter fixture
 * exists inside the Jest test database (`queueless_jest_test`).
 */
export async function ensureJestOfficeFixture() {
  let office = await Business.findOne({ officeCode: 'OFF-JEST-01' });
  if (!office) {
    office = await Business.create({
      name: 'Jest Isolated Medical Center',
      officeCode: 'OFF-JEST-01',
      category: 'hospital',
      address: '100 Test Verification Ave',
      city: 'Bengaluru',
      contactEmail: 'contact@jestmedical.local',
      contactPhone: '+91 8000000000',
      numberOfCounters: 2,
      operatingHours: '08:00 - 20:00',
      status: 'ACTIVE',
      isActive: true,
    });
  }

  let service = await Service.findOne({ business: office._id, prefix: 'JST' });
  if (!service) {
    service = await Service.create({
      business: office._id,
      name: 'General Diagnostics',
      description: 'Isolated Jest evaluation service',
      prefix: 'JST',
      averageServiceMinutes: 8,
      isActive: true,
    });
  }

  let queue = await Queue.findOne({ business: office._id, service: service._id });
  if (!queue) {
    queue = await Queue.create({
      business: office._id,
      service: service._id,
      name: 'General Diagnostics Queue',
      status: 'active',
      activeCounters: 1,
      totalCounters: 2,
    });
  }

  let counter = await Counter.findOne({ office: office._id, counterNumber: 1 });
  if (!counter) {
    counter = await Counter.create({
      office: office._id,
      counterNumber: 1,
      name: 'Counter 1',
      assignedService: service._id,
      status: 'OPEN',
    });
  }

  return { office, service, queue, counter };
}
