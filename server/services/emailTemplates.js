/**
 * QueueLess Responsive HTML & Plain-Text Email Templates
 * Clean, professional light theme matching the QueueLess application UI.
 */

function escapeHtml(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatTime(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatStatusBadge(status) {
  const raw = String(status || 'WAITING').toUpperCase();
  if (raw === 'CALLING') return 'CALLED';
  return raw;
}

const STATUS_BADGE_STYLES = {
  WAITING: { bg: '#FFFBEB', border: '#FDE68A', text: '#92400E' },
  CALLED: { bg: '#EFF6FF', border: '#BFDBFE', text: '#1E40AF' },
  APPROACHING: { bg: '#EFF6FF', border: '#BFDBFE', text: '#1E40AF' },
  SERVING: { bg: '#ECFDF5', border: '#A7F3D0', text: '#065F46' },
  COMPLETED: { bg: '#F1F5F9', border: '#CBD5E1', text: '#0F172A' },
  SKIPPED: { bg: '#FEF2F2', border: '#FECACA', text: '#991B1B' },
  CANCELLED: { bg: '#FEF2F2', border: '#FECACA', text: '#991B1B' },
  WELCOME: { bg: '#ECFDF5', border: '#A7F3D0', text: '#065F46' },
  OTP: { bg: '#EFF6FF', border: '#BFDBFE', text: '#1E40AF' },
  INVITE: { bg: '#EFF6FF', border: '#BFDBFE', text: '#1E40AF' },
  RESET: { bg: '#FFFBEB', border: '#FDE68A', text: '#92400E' },
};

function buildDigitalPassHtml({ tokenNumber, digitalPass }) {
  if (!digitalPass) return '';

  const customerLine = digitalPass.customerName
    ? `<div style="font-size:13px;font-weight:600;color:#0F172A;margin-top:8px;">Customer: ${escapeHtml(digitalPass.customerName)}</div>`
    : '';

  const qrCardHtml = digitalPass.qrCid
    ? `
              <!-- Encrypted Check-in QR Card -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #E2E8F0;border-radius:10px;background-color:#FFFFFF;margin-bottom:16px;">
                <tr>
                  <td style="padding:16px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td width="148" valign="top" style="padding-right:16px;">
                          <img src="cid:${escapeHtml(digitalPass.qrCid)}" alt="Encrypted Check-in QR" width="136" height="136" style="display:block;width:136px;height:136px;border:1px solid #E2E8F0;border-radius:8px;background-color:#FFFFFF;" />
                        </td>
                        <td valign="top" style="font-size:13px;line-height:1.5;color:#475569;">
                          <div style="font-size:14px;font-weight:700;color:#0F172A;margin-bottom:6px;">Encrypted Check-in QR</div>
                          <div style="margin-bottom:8px;">Scan at desk or kiosk when your token is called for instant verification.</div>
                          ${digitalPass.issuedAt ? `<div style="font-size:12px;color:#64748B;margin-bottom:10px;">Issued: ${escapeHtml(digitalPass.issuedAt)}</div>` : ''}
                          ${digitalPass.passUrl ? `<a href="${escapeHtml(digitalPass.passUrl)}" style="display:inline-block;padding:8px 14px;border:1px solid #CBD5E1;border-radius:6px;background-color:#FFFFFF;color:#0F172A;text-decoration:none;font-size:12px;font-weight:600;">View Live Pass</a>` : ''}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>`
    : '';

  const waitLabel = digitalPass.estimatedWait ? `~${digitalPass.estimatedWait}` : '~0 mins';

  return `
              <!-- Digital Token Pass Card -->
              <div style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:18px;text-align:center;margin-bottom:16px;">
                <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#64748B;">
                  Queue Token Number
                </div>
                <div style="font-size:30px;font-weight:700;font-family:'Courier New',Courier,monospace;color:#0F172A;letter-spacing:0.08em;margin-top:6px;">
                  ${escapeHtml(tokenNumber)}
                </div>
                ${customerLine}
              </div>
              ${qrCardHtml}
              <!-- Live Status Summary Boxes -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:18px;">
                <tr>
                  <td width="48%" valign="top" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:12px;text-align:center;">
                    <div style="font-size:12px;color:#475569;font-weight:500;">People Ahead</div>
                    <div style="font-size:20px;font-weight:700;color:#D97706;margin-top:4px;">${escapeHtml(String(digitalPass.peopleAhead ?? 0))}</div>
                  </td>
                  <td width="4%">&nbsp;</td>
                  <td width="48%" valign="top" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:12px;text-align:center;">
                    <div style="font-size:12px;color:#475569;font-weight:500;">Est. Wait Time</div>
                    <div style="font-size:20px;font-weight:700;color:#059669;margin-top:4px;">${escapeHtml(waitLabel)}</div>
                  </td>
                </tr>
                <tr><td colspan="3" style="height:10px;font-size:1px;line-height:1px;">&nbsp;</td></tr>
                <tr>
                  <td colspan="3" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:12px 14px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td width="50%" valign="top" style="padding-right:10px;">
                          <div style="font-size:12px;color:#64748B;">Assigned Counter</div>
                          <div style="font-size:13px;font-weight:700;color:#0F172A;margin-top:3px;">${escapeHtml(digitalPass.assignedCounter || 'Pending assignment')}</div>
                        </td>
                        <td width="50%" valign="top">
                          <div style="font-size:12px;color:#64748B;">Doctor / Staff</div>
                          <div style="font-size:13px;font-weight:700;color:#0F172A;margin-top:3px;">${escapeHtml(digitalPass.assignedDoctor || 'Pending')}</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>`;
}

function buildLayout({
  preheader,
  heading,
  intro,
  tokenNumber,
  highlightLabel = 'Queue Token Number',
  highlightValue,
  statusLabel,
  rows = [],
  callout = '',
  officeContact = {},
  passUrl = '',
  ctaLabel = 'View Live Digital Pass',
  digitalPass = null,
}) {
  const badgeStyle = STATUS_BADGE_STYLES[statusLabel] || STATUS_BADGE_STYLES.WAITING;
  const displayHighlight = highlightValue !== undefined ? highlightValue : tokenNumber;
  const highlightCardHtml = digitalPass
    ? buildDigitalPassHtml({ tokenNumber, digitalPass })
    : displayHighlight
      ? `
              <!-- Prominent Highlight Card -->
              <div style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:18px;text-align:center;margin-bottom:20px;">
                <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#64748B;">
                  ${escapeHtml(highlightLabel)}
                </div>
                <div style="font-size:28px;font-weight:700;font-family:'Courier New',Courier,monospace;color:#0F172A;letter-spacing:0.08em;margin-top:6px;">
                  ${escapeHtml(displayHighlight)}
                </div>
              </div>`
      : '';

  const rowsHtml = rows
    .filter((r) => r.value !== undefined && r.value !== null && String(r.value).trim() !== '')
    .map(
      (r) => `
      <tr>
        <td style="padding:10px 14px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#475569;font-weight:600;width:42%;vertical-align:top;">
          ${escapeHtml(r.label)}
        </td>
        <td style="padding:10px 14px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#0F172A;font-weight:500;vertical-align:top;">
          ${escapeHtml(r.value)}
        </td>
      </tr>`
    )
    .join('');

  const contactParts = [];
  if (officeContact.phone) contactParts.push(`Phone: ${escapeHtml(officeContact.phone)}`);
  if (officeContact.email) contactParts.push(`Email: ${escapeHtml(officeContact.email)}`);
  const contactHtml = contactParts.length
    ? `<p style="margin:6px 0 0;font-size:12px;color:#64748B;">Office Contact: ${contactParts.join(' &bull; ')}</p>`
    : '';

  const calloutHtml = callout
    ? `<div style="margin:18px 0 0;padding:14px 16px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-left:4px solid #0F172A;border-radius:6px;font-size:13px;line-height:1.55;color:#334155;">
        ${escapeHtml(callout)}
       </div>`
    : '';

  const ctaHtml = passUrl
    ? `<div style="margin:20px 0 4px;text-align:center;">
        <a href="${escapeHtml(passUrl)}" style="display:inline-block;padding:11px 22px;background-color:#0F172A;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:600;border-radius:6px;">
          ${escapeHtml(ctaLabel)}
        </a>
       </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F8FAFC;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="background-color:#0F172A;padding:20px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td>
                    <span style="font-size:19px;font-weight:700;letter-spacing:-0.02em;color:#FFFFFF;">QueueLess</span>
                    <span style="display:block;font-size:12px;color:#94A3B8;margin-top:2px;">Smart Queue Management System</span>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:4px 10px;border-radius:4px;font-size:11px;font-weight:700;letter-spacing:0.04em;background-color:${badgeStyle.bg};color:${badgeStyle.text};border:1px solid ${badgeStyle.border};">
                      ${escapeHtml(statusLabel)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:26px 24px;">
              <h1 style="margin:0 0 8px;font-size:20px;font-weight:700;color:#0F172A;">${escapeHtml(heading)}</h1>
              <p style="margin:0 0 20px;font-size:14px;line-height:1.55;color:#475569;">${escapeHtml(intro)}</p>

              ${highlightCardHtml}

              <!-- Details Table -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #E2E8F0;border-radius:8px;border-collapse:collapse;">
                ${rowsHtml}
              </table>

              ${calloutHtml}
              ${ctaHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#F8FAFC;padding:16px 24px;border-top:1px solid #E2E8F0;">
              <p style="margin:0;font-size:12px;color:#64748B;">
                This is an automated service notification from QueueLess. Please do not reply directly to this automated message.
              </p>
              ${contactHtml}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildPlainText({
  heading,
  intro,
  tokenNumber,
  highlightLabel = 'Token Number',
  highlightValue,
  statusLabel,
  rows = [],
  callout = '',
  officeContact = {},
  passUrl = '',
}) {
  const displayHighlight = highlightValue !== undefined ? highlightValue : tokenNumber;
  const lines = [
    `QueueLess - ${heading}`,
    '='.repeat(48),
    intro,
    '',
    ...(displayHighlight ? [`${highlightLabel}: ${displayHighlight}`] : []),
    `Status: ${statusLabel}`,
    '',
    ...rows
      .filter((r) => r.value !== undefined && r.value !== null && String(r.value).trim() !== '')
      .map((r) => `${r.label}: ${r.value}`),
  ];

  if (callout) {
    lines.push('', callout);
  }
  if (officeContact.phone || officeContact.email) {
    lines.push(
      '',
      `Office Contact: ${[officeContact.phone, officeContact.email].filter(Boolean).join(' | ')}`
    );
  }
  if (passUrl) {
    lines.push('', `Live Digital Pass: ${passUrl}`);
  }
  lines.push('', 'QueueLess Smart Queue Management System');
  return lines.join('\n');
}

function extractContext(ctx) {
  const officeName = ctx.office?.name || 'Service Office';
  const officeAddress = [ctx.office?.address, ctx.office?.city].filter(Boolean).join(', ');
  const officeContact = {
    phone: ctx.office?.contactPhone || ctx.office?.contactDetails?.phone || '',
    email: ctx.office?.contactEmail || ctx.office?.contactDetails?.email || '',
  };
  const serviceName = ctx.service?.name || 'General Service';
  const customerName = ctx.token.customerName || 'Valued Customer';
  const customerEmail = ctx.token.customerEmail || ctx.token.user?.email || '';
  const customerPhone = ctx.token.phone || '';
  const tokenNumber = ctx.token.tokenNumber;
  const position = ctx.token.position ?? ((ctx.token.peopleAhead ?? 0) + 1);
  const bookingDate = ctx.token.bookingDate || formatDate(ctx.token.joinedAt);
  const bookingTime = formatTime(ctx.token.joinedAt);
  const assignedCounter = ctx.token.assignedCounter || '';
  const assignedDoctor = ctx.token.assignedDoctor || ctx.token.assignedStaffName || '';
  const peopleAhead = ctx.token.peopleAhead ?? 0;
  const estimatedWait = `${ctx.token.estimatedWaitMinutes ?? 0} mins`;
  const statusLabel = formatStatusBadge(ctx.token.status);
  const passUrl = ctx.token.qrCodeData || '';
  const qrTokenHash = ctx.token.qrTokenHash || '';

  return {
    officeName,
    officeAddress,
    officeContact,
    serviceName,
    customerName,
    customerEmail,
    customerPhone,
    tokenNumber,
    position,
    bookingDate,
    bookingTime,
    assignedCounter,
    assignedDoctor,
    peopleAhead,
    estimatedWait,
    statusLabel,
    passUrl,
    qrTokenHash,
  };
}

export function buildTokenBookedEmail(ctx) {
  const d = extractContext(ctx);
  const counterLabel = d.assignedCounter || 'Pending assignment';
  const doctorLabel = d.assignedDoctor || 'Pending';
  const rows = [
    { label: 'Customer Name', value: d.customerName },
    { label: 'Registered Email', value: d.customerEmail },
    { label: 'Phone Number', value: d.customerPhone },
    { label: 'Office / Hospital', value: d.officeName },
    { label: 'Office Address', value: d.officeAddress },
    { label: 'Selected Service / Dept', value: d.serviceName },
    { label: 'Booking Date', value: d.bookingDate },
    { label: 'Booking Time', value: d.bookingTime },
    { label: 'Queue Position', value: `#${d.position}` },
    { label: 'People Ahead', value: `${d.peopleAhead}` },
    { label: 'Estimated Wait Time', value: d.estimatedWait },
    { label: 'Assigned Counter', value: counterLabel },
    { label: 'Assigned Doctor / Staff', value: doctorLabel },
    { label: 'Current Status', value: d.statusLabel },
    { label: 'QR Pass Reference', value: d.qrTokenHash ? d.qrTokenHash.slice(0, 12).toUpperCase() : '' },
  ];

  const payload = {
    preheader: `Token ${d.tokenNumber} confirmed for ${d.officeName} (${d.serviceName})`,
    heading: 'Token Booking Confirmed',
    intro: `Hello ${d.customerName}, your virtual queue token has been successfully generated and saved. Present your encrypted QR pass below at the desk or kiosk when your token is called.`,
    tokenNumber: d.tokenNumber,
    statusLabel: d.statusLabel,
    rows,
    callout: 'Please keep your digital pass ready. You will receive an email alert when your token is approaching or called to a counter.',
    officeContact: d.officeContact,
    passUrl: d.passUrl,
    digitalPass: {
      qrCid: ctx.qrCid || '',
      customerName: d.customerName,
      issuedAt: d.bookingTime,
      peopleAhead: d.peopleAhead,
      estimatedWait: d.estimatedWait,
      assignedCounter: counterLabel,
      assignedDoctor: doctorLabel,
      passUrl: d.passUrl,
    },
  };

  return {
    subject: `[QueueLess] Token ${d.tokenNumber} Confirmed — ${d.officeName}`,
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}

export function buildTokenApproachingEmail(ctx) {
  const d = extractContext(ctx);
  const counterLabel = d.assignedCounter || 'Pending assignment';
  const doctorLabel = d.assignedDoctor || 'Pending';
  const rows = [
    { label: 'Customer Name', value: d.customerName },
    { label: 'Office / Branch', value: d.officeName },
    { label: 'Office Address', value: d.officeAddress },
    { label: 'Selected Service', value: d.serviceName },
    { label: 'People Ahead', value: `${d.peopleAhead}` },
    { label: 'Estimated Wait Time', value: d.estimatedWait },
    { label: 'Assigned Counter', value: counterLabel },
    { label: 'Doctor / Staff', value: doctorLabel },
  ];

  const payload = {
    preheader: `Token ${d.tokenNumber} is approaching its turn (${d.peopleAhead} ahead)`,
    heading: 'Your Turn Is Approaching',
    intro: `Hello ${d.customerName}, your queue token at ${d.officeName} is almost up. There are currently ${d.peopleAhead} visitor(s) ahead of you.`,
    tokenNumber: d.tokenNumber,
    statusLabel: 'APPROACHING',
    rows,
    callout: 'Please begin heading toward the office waiting area so you are ready when your token number is called.',
    officeContact: d.officeContact,
    passUrl: d.passUrl,
    digitalPass: ctx.qrCid
      ? {
          qrCid: ctx.qrCid,
          customerName: d.customerName,
          issuedAt: d.bookingTime,
          peopleAhead: d.peopleAhead,
          estimatedWait: d.estimatedWait,
          assignedCounter: counterLabel,
          assignedDoctor: doctorLabel,
          passUrl: d.passUrl,
        }
      : null,
  };

  return {
    subject: `[QueueLess] Turn Approaching: Token ${d.tokenNumber} — ${d.officeName}`,
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}

export function buildTokenCalledEmail(ctx, { isRecall = false } = {}) {
  const d = extractContext(ctx);
  const counterDisplay = d.assignedCounter || 'Service Counter';
  const doctorDisplay = d.assignedDoctor || 'Pending';
  const rows = [
    { label: 'Customer Name', value: d.customerName },
    { label: 'Office / Branch', value: d.officeName },
    { label: 'Office Address', value: d.officeAddress },
    { label: 'Selected Service', value: d.serviceName },
    { label: 'Counter Number', value: counterDisplay },
    { label: 'Assigned Doctor / Staff', value: doctorDisplay },
    { label: 'Called At', value: formatTime(ctx.token.calledAt || new Date()) },
  ];

  const heading = isRecall ? 'Final Recall — Proceed to Counter' : 'Your Token Has Been Called';
  const intro = isRecall
    ? `Hello ${d.customerName}, this is a recall notice for your token at ${d.officeName}. Please proceed immediately to ${counterDisplay}.`
    : `Hello ${d.customerName}, it is your turn now! Please proceed immediately to ${counterDisplay} at ${d.officeName} with your QueueLess pass.`;

  const payload = {
    preheader: `Token ${d.tokenNumber} called to ${counterDisplay} at ${d.officeName}`,
    heading,
    intro,
    tokenNumber: d.tokenNumber,
    statusLabel: 'CALLED',
    rows,
    callout: `Action Required: Proceed to ${counterDisplay} now. Unanswered calls may be marked as skipped after the grace period.`,
    officeContact: d.officeContact,
    passUrl: d.passUrl,
    digitalPass: ctx.qrCid
      ? {
          qrCid: ctx.qrCid,
          customerName: d.customerName,
          issuedAt: d.bookingTime,
          peopleAhead: 0,
          estimatedWait: '0 mins',
          assignedCounter: counterDisplay,
          assignedDoctor: doctorDisplay,
          passUrl: d.passUrl,
        }
      : null,
  };

  return {
    subject: `[QueueLess] ${isRecall ? 'Recall Notice: ' : ''}Token ${d.tokenNumber} Called to ${counterDisplay}`,
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}

export function buildTokenSkippedEmail(ctx) {
  const d = extractContext(ctx);
  const contactHint = d.officeContact.phone || d.officeContact.email
    ? `Please contact the office (${[d.officeContact.phone, d.officeContact.email].filter(Boolean).join(' / ')}) or speak with the reception desk to request a re-queue or recall if supported.`
    : 'Please visit the office reception desk or check in with counter staff to request a re-queue or another call if supported.';

  const rows = [
    { label: 'Customer Name', value: d.customerName },
    { label: 'Office / Branch', value: d.officeName },
    { label: 'Selected Service', value: d.serviceName },
    { label: 'Current Status', value: 'SKIPPED' },
    { label: 'Skipped At', value: formatTime(ctx.token.skippedAt || new Date()) },
  ];

  const payload = {
    preheader: `Token ${d.tokenNumber} was marked skipped at ${d.officeName}`,
    heading: 'Token Marked as Skipped',
    intro: `Hello ${d.customerName}, your token ${d.tokenNumber} at ${d.officeName} was marked as skipped because you did not arrive at the counter when called.`,
    tokenNumber: d.tokenNumber,
    statusLabel: 'SKIPPED',
    rows,
    callout: contactHint,
    officeContact: d.officeContact,
    passUrl: d.passUrl,
  };

  return {
    subject: `[QueueLess] Token ${d.tokenNumber} Skipped — ${d.officeName}`,
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}

export function buildTokenCompletedEmail(ctx) {
  const d = extractContext(ctx);
  const rows = [
    { label: 'Customer Name', value: d.customerName },
    { label: 'Office / Branch', value: d.officeName },
    { label: 'Office Address', value: d.officeAddress },
    { label: 'Service Completed', value: d.serviceName },
    { label: 'Counter', value: d.assignedCounter || 'Service Counter' },
    { label: 'Assigned Doctor / Staff', value: d.assignedDoctor },
    { label: 'Completed At', value: formatTime(ctx.token.completedAt || new Date()) },
    { label: 'Final Status', value: 'COMPLETED' },
  ];

  const payload = {
    preheader: `Service completed for Token ${d.tokenNumber} at ${d.officeName}`,
    heading: 'Service Completed — Thank You',
    intro: `Hello ${d.customerName}, your service for token ${d.tokenNumber} at ${d.officeName} has been completed.`,
    tokenNumber: d.tokenNumber,
    statusLabel: 'COMPLETED',
    rows,
    callout: 'Thank you for using QueueLess. We appreciate your visit.',
    officeContact: d.officeContact,
  };

  return {
    subject: `[QueueLess] Service Completed for Token ${d.tokenNumber} — ${d.officeName}`,
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}

export function buildTokenCancelledEmail(ctx) {
  const d = extractContext(ctx);
  const rows = [
    { label: 'Customer Name', value: d.customerName },
    { label: 'Office / Branch', value: d.officeName },
    { label: 'Selected Service', value: d.serviceName },
    { label: 'Cancelled At', value: formatTime(ctx.token.cancelledAt || new Date()) },
    { label: 'Current Status', value: 'CANCELLED' },
  ];

  const payload = {
    preheader: `Token ${d.tokenNumber} has been cancelled`,
    heading: 'Token Cancelled',
    intro: `Hello ${d.customerName}, your queue token ${d.tokenNumber} for ${d.officeName} (${d.serviceName}) has been cancelled and removed from the active queue.`,
    tokenNumber: d.tokenNumber,
    statusLabel: 'CANCELLED',
    rows,
    callout: 'If you still need assistance, you may book a new virtual token at any time through QueueLess.',
    officeContact: d.officeContact,
  };

  return {
    subject: `[QueueLess] Token ${d.tokenNumber} Cancelled — ${d.officeName}`,
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}

export function buildTokenServingEmail(ctx) {
  const d = extractContext(ctx);
  const counterDisplay = d.assignedCounter || 'Service Counter';
  const rows = [
    { label: 'Customer Name', value: d.customerName },
    { label: 'Office / Branch', value: d.officeName },
    { label: 'Selected Service', value: d.serviceName },
    { label: 'Assigned Counter', value: counterDisplay },
    { label: 'Serving Started At', value: formatTime(ctx.token.serviceStartedAt || new Date()) },
    { label: 'Current Status', value: 'SERVING' },
  ];

  const payload = {
    preheader: `Token ${d.tokenNumber} is currently being served at ${counterDisplay}`,
    heading: 'You Are Currently Being Served',
    intro: `Hello ${d.customerName}, your service for token ${d.tokenNumber} is now in progress at ${counterDisplay} (${d.officeName}).`,
    tokenNumber: d.tokenNumber,
    statusLabel: 'SERVING',
    rows,
    callout: 'You are currently being served. You will receive a completion confirmation once your service finishes.',
    officeContact: d.officeContact,
  };

  return {
    subject: `[QueueLess] Serving Now: Token ${d.tokenNumber} — ${d.officeName}`,
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}

export function buildWelcomeEmail(user = {}, portalUrl = '') {
  const userName = user?.name?.trim() || 'Valued User';
  const accountEmail = user?.email?.trim() || '';
  const accountRole = String(user?.role || 'CUSTOMER').toUpperCase();
  const rows = [
    { label: 'Account Name', value: userName },
    { label: 'Registered Email', value: accountEmail },
    { label: 'Account Role', value: accountRole },
    { label: 'Joined On', value: formatDate(user?.createdAt || new Date()) },
  ];

  const payload = {
    preheader: `Welcome to QueueLess, ${userName}! Your Smart Queue account is ready.`,
    heading: `Welcome to QueueLess, ${userName}!`,
    intro:
      'Thank you for registering with QueueLess — Smart Queue Management System. Your account is now active, and you can book virtual queue tokens online, receive QR digital passes, track live waiting times, and get real-time status notifications by email.',
    highlightValue: '',
    statusLabel: 'WELCOME',
    rows,
    callout:
      'How Token Booking Works: Select an office or hospital department, choose your service, and generate an instant digital token. You will see people ahead of you, AI-estimated waiting time, and receive automatic email alerts when your turn approaches or your token is called.',
    passUrl: portalUrl,
    ctaLabel: 'Open QueueLess Portal',
  };

  return {
    subject: 'Welcome to QueueLess — Your Smart Queue Account Is Ready',
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}

export function buildOtpLoginEmail({ name = '', email = '', otp = '', expiresMinutes = 10 }) {
  const displayName = name?.trim() || 'QueueLess User';
  const rows = [
    { label: 'Account Email', value: email },
    { label: 'Validity Period', value: `${expiresMinutes} minutes` },
    { label: 'Authentication Type', value: 'Single-Use Email OTP Login' },
  ];

  const payload = {
    preheader: `Your QueueLess login verification code is ${otp} (valid for ${expiresMinutes} minutes)`,
    heading: 'Your QueueLess Login OTP',
    intro: `Hello ${displayName}, use the one-time verification code below to sign in to your QueueLess account.`,
    highlightLabel: 'One-Time Login Code',
    highlightValue: String(otp),
    statusLabel: 'OTP',
    rows,
    callout: `This verification code expires in ${expiresMinutes} minutes and can only be used once. If you did not request this login code, please ignore this email.`,
  };

  return {
    subject: `[QueueLess] Your Login Verification Code: ${otp}`,
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}

export function buildAccountInviteEmail({
  name = '',
  email = '',
  roleLabel = 'Office Staff',
  officeName = 'QueueLess Office',
  setupUrl = '',
  setupToken = '',
  isReset = false,
}) {
  const displayName = name?.trim() || 'Team Member';
  const rows = [
    { label: 'Account Holder', value: displayName },
    { label: 'Account Email', value: email },
    { label: 'Assigned Office / Hospital', value: officeName },
    { label: 'Assigned Role', value: roleLabel },
    ...(setupToken ? [{ label: 'Activation / Setup Token', value: setupToken }] : []),
  ];

  const heading = isReset
    ? `Password Reset & Access Setup — ${officeName}`
    : `You Have Been Added to ${officeName}`;
  const intro = isReset
    ? `Hello ${displayName}, a QueueLess administrator initiated a secure password reset for your ${roleLabel} account at ${officeName}. Use the secure setup link below to choose a new password.`
    : `Hello ${displayName}, your ${roleLabel} account for ${officeName} has been provisioned on QueueLess. For your security, passwords are never emailed in plain text—use the button below to activate your password or sign in via the portal.`;

  const payload = {
    preheader: `${heading} (${email})`,
    heading,
    intro,
    highlightValue: '',
    statusLabel: isReset ? 'RESET' : 'INVITE',
    rows,
    callout: setupToken
      ? 'This single-use setup link expires in 24 hours. Keep your credentials private and never share your password.'
      : 'Sign in using the QueueLess Login portal or request a single-use Email OTP at any time.',
    passUrl: setupUrl,
    ctaLabel: setupToken ? 'Set Password & Activate Account' : 'Open Office Portal Login',
  };

  return {
    subject: isReset
      ? `[QueueLess] Account Access Reset — ${officeName}`
      : `[QueueLess] Account Invitation: ${officeName}`,
    html: buildLayout(payload),
    text: buildPlainText(payload),
  };
}
