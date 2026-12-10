import { io } from 'socket.io-client';

const BASE = 'http://localhost:5000/api';
const SOCKET_URL = 'http://localhost:5000';

let passed = 0;
let failed = 0;

function assert(cond, label) {
  if (cond) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

async function api(path, options = {}, token = null) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function run() {
  console.log('\n======================================================');
  console.log('🧪 QueueLess Office Panel E2E, RBAC & Socket.IO Test');
  console.log('======================================================\n');

  // 1. Health & MongoDB Check
  const health = await api('/health');
  assert(health.status === 200 && health.data.database === 'Connected', 'API health & MongoDB connected');

  // 2. Office Login & Role Enforcement
  console.log('\nTest 1: Office Authentication & Role Enforcement');
  const custOfficeLogin = await api('/auth/office-login', {
    method: 'POST',
    body: JSON.stringify({ email: 'customer@queueless.com', password: 'password123' }),
  });
  assert(custOfficeLogin.status === 403, 'Customer blocked from /api/auth/office-login (403)');

  const staffLogin = await api('/auth/office-login', {
    method: 'POST',
    body: JSON.stringify({ email: 'officestaff@queueless.com', password: 'password123' }),
  });
  assert(staffLogin.status === 200 && staffLogin.data.data?.token, 'OFFICE_STAFF login succeeds');
  const staffToken = staffLogin.data.data.token;

  const adminLogin = await api('/auth/office-login', {
    method: 'POST',
    body: JSON.stringify({ email: 'officeadmin@queueless.com', password: 'password123' }),
  });
  assert(adminLogin.status === 200 && adminLogin.data.data?.token, 'OFFICE_ADMIN login succeeds');
  const adminToken = adminLogin.data.data.token;

  const superLogin = await api('/auth/office-login', {
    method: 'POST',
    body: JSON.stringify({ email: 'superadmin@queueless.com', password: 'password123' }),
  });
  assert(superLogin.status === 200 && superLogin.data.data?.token, 'SUPER_ADMIN login succeeds');
  const superToken = superLogin.data.data.token;

  const custLogin = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'customer@queueless.com', password: 'password123' }),
  });
  const customerToken = custLogin.data.data.token;

  // 3. Unauthenticated & Customer route protection
  const unauthDash = await api('/office/dashboard');
  assert(unauthDash.status === 401, 'Unauthenticated request to /api/office/dashboard rejected (401)');

  const custDash = await api('/office/dashboard', {}, customerToken);
  assert(custDash.status === 403, 'Customer JWT blocked from /api/office/dashboard (403)');

  // 4. Office-Specific Data Isolation & Role Permissions
  console.log('\nTest 2: Office Isolation & RBAC Permissions');
  const allOfficesRes = await api('/office/offices', {}, superToken);
  assert(allOfficesRes.status === 200 && allOfficesRes.data.data.length >= 5, 'SUPER_ADMIN sees all offices');
  const apollo = allOfficesRes.data.data.find((o) => o.name.includes('Apollo'));
  const bank = allOfficesRes.data.data.find((o) => o.name.includes('Bank'));
  assert(Boolean(apollo && bank), 'Found Apollo and Bank offices');

  const crossOfficeRes = await api(`/office/dashboard?officeId=${bank._id}`, {}, adminToken);
  assert(crossOfficeRes.status === 403, 'Apollo OFFICE_ADMIN blocked from Bank office data (403)');

  const staffCreateSvc = await api('/office/services', {
    method: 'POST',
    body: JSON.stringify({ name: 'Unauthorized Service', prefix: 'UNAUTH', averageServiceMinutes: 5 }),
  }, staffToken);
  assert(staffCreateSvc.status === 403, 'OFFICE_STAFF blocked from creating services (403)');

  const adminSuperStats = await api('/office/super-stats', {}, adminToken);
  assert(adminSuperStats.status === 403, 'OFFICE_ADMIN blocked from /api/office/super-stats (403)');

  const superStatsRes = await api('/office/super-stats', {}, superToken);
  assert(superStatsRes.status === 200 && superStatsRes.data.data.totalOffices >= 5, 'SUPER_ADMIN accesses system-wide stats');

  // 5. Real DB Dashboard Stats
  console.log('\nTest 3: Office Dashboard Real DB Stats');
  const dashRes = await api('/office/dashboard', {}, adminToken);
  assert(dashRes.status === 200 && dashRes.data.data.stats, 'Office dashboard loaded');
  const initialWaiting = dashRes.data.data.stats.currentlyWaiting;

  // 6. Customer Booking + Socket.IO Synchronization + Queue Visibility
  console.log('\nTest 4: Customer Booking & Real-time Office Synchronization');
  const queuesRes = await api(`/queues?businessId=${apollo._id}`);
  const opdQueue = queuesRes.data.data[0];

  const officeSocket = io(SOCKET_URL, {
    transports: ['websocket'],
    auth: { token: adminToken },
  });
  const customerSocket = io(SOCKET_URL, {
    transports: ['websocket'],
    auth: { token: customerToken },
  });

  await Promise.all([
    new Promise((res) => officeSocket.on('connect', res)),
    new Promise((res) => customerSocket.on('connect', res)),
  ]);

  officeSocket.emit('join_office', apollo._id);
  customerSocket.emit('subscribe_user', custLogin.data.data.user._id);

  let officeReceivedUpdate = false;
  officeSocket.on('office_queue_updated', () => {
    officeReceivedUpdate = true;
  });

  const bookRes = await api(`/queues/${opdQueue._id}/join`, {
    method: 'POST',
    body: JSON.stringify({
      customerName: 'Sync Test Customer',
      phone: '+1 555-7777',
      partySize: 1,
    }),
  }, customerToken);

  assert(bookRes.status === 201 && bookRes.data.data?.tokenNumber, `Customer booked token ${bookRes.data.data?.tokenNumber}`);
  const bookedToken = bookRes.data.data;

  customerSocket.emit('join_token', bookedToken._id);

  await new Promise((r) => setTimeout(r, 300));
  assert(officeReceivedUpdate, 'Office Socket.IO room received real-time booking update');

  const dashAfterBook = await api('/office/dashboard', {}, adminToken);
  assert(dashAfterBook.data.data.stats.currentlyWaiting === initialWaiting + 1, 'Waiting count incremented in MongoDB');

  const officeQueueRes = await api('/office/queue', {}, staffToken);
  const foundInOffice = officeQueueRes.data.data.tokens.some((t) => t._id === bookedToken._id);
  assert(foundInOffice, 'Booked token appears in Office Live Queue');

  // 7. Live Queue Lifecycle Actions & Customer Socket Notification
  console.log('\nTest 5: Queue Actions, Invalid Transitions & Customer Notifications');
  let customerNotified = false;
  let customerStatusChanged = false;
  customerSocket.on('new_notification', () => {
    customerNotified = true;
  });
  customerSocket.on('token_status_changed', (payload) => {
    if (payload.tokenId === bookedToken._id || payload._id === bookedToken._id) {
      customerStatusChanged = true;
    }
  });

  // Recall before calling must fail (invalid transition)
  const invalidRecall = await api(`/office/tokens/${bookedToken._id}/recall`, { method: 'POST' }, staffToken);
  assert(invalidRecall.status === 400, 'Recalling a WAITING token rejected (400)');

  // Call Next or serve/call until booked token or serve directly via call-next loop
  const serveRes = await api(`/office/tokens/${bookedToken._id}/serve`, {
    method: 'POST',
    body: JSON.stringify({ counterName: 'Counter 1' }),
  }, staffToken);
  assert(serveRes.status === 200 && serveRes.data.data.status === 'serving', 'Staff started serving token');

  const completeRes = await api(`/office/tokens/${bookedToken._id}/complete`, {
    method: 'POST',
    body: JSON.stringify({ counterName: 'Counter 1' }),
  }, staffToken);
  assert(completeRes.status === 200 && completeRes.data.data.status === 'completed', 'Staff completed token');

  await new Promise((r) => setTimeout(r, 300));
  assert(customerNotified && customerStatusChanged, 'Customer received real-time Socket.IO notification & status update');

  // Duplicate completion prevention
  const dupComplete = await api(`/office/tokens/${bookedToken._id}/complete`, { method: 'POST' }, staffToken);
  assert(dupComplete.status === 400, 'Duplicate token completion rejected (400)');

  // 8. Admin Services, Staff, Counters CRUD
  console.log('\nTest 6: Office Admin Services, Staff & Counters Management');
  const newSvcRes = await api('/office/services', {
    method: 'POST',
    body: JSON.stringify({ name: 'Express Billing', prefix: 'BILL', averageServiceMinutes: 5 }),
  }, adminToken);
  assert(newSvcRes.status === 201 && newSvcRes.data.data.service?._id, 'OFFICE_ADMIN created new service');
  const newSvcId = newSvcRes.data.data.service._id;

  const toggleSvcRes = await api(`/office/services/${newSvcId}/toggle`, { method: 'PATCH' }, adminToken);
  assert(toggleSvcRes.status === 200 && toggleSvcRes.data.data.isActive === false, 'OFFICE_ADMIN disabled service');

  const newCounterRes = await api('/office/counters', {
    method: 'POST',
    body: JSON.stringify({ name: 'Counter 99', counterNumber: 99 }),
  }, adminToken);
  assert(newCounterRes.status === 201 && newCounterRes.data.data._id, 'OFFICE_ADMIN added counter');
  const newCounterId = newCounterRes.data.data._id;

  const delCounterRes = await api(`/office/counters/${newCounterId}`, { method: 'DELETE' }, adminToken);
  assert(delCounterRes.status === 200, 'OFFICE_ADMIN deleted idle counter');

  // 9. History & Audit Logs
  const histRes = await api('/office/history', {}, adminToken);
  assert(histRes.status === 200 && histRes.data.data.auditLogs.length > 0, 'Audit logs recorded and retrieved');

  officeSocket.disconnect();
  customerSocket.disconnect();

  console.log(`\n📊 Office Panel E2E Results: ${passed} Passed, ${failed} Failed`);
  if (failed > 0) process.exit(1);
  process.exit(0);
}

run().catch((err) => {
  console.error('Test suite error:', err);
  process.exit(1);
});
